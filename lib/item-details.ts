import type { ItemData, ItemType } from "./items.ts";

export const environments = ["Production", "Staging", "Development"] as const;
export type Environment = (typeof environments)[number] | "";

type Field = {
  key: string;
  label: string;
  options?: readonly string[];
  input?: "email" | "date" | "number" | "private";
};

const expires = { key: "expires", label: "Expiration date", input: "date" } as const;
const port = { key: "port", label: "Port", input: "number" } as const;
export const fields: Record<ItemType, readonly Field[]> = {
  login: [
    expires,
    { key: "accountId", label: "Account ID" },
    { key: "recoveryEmail", label: "Recovery email", input: "email" },
  ],
  server: [
    expires,
    { key: "protocol", label: "Protocol", options: ["SSH", "SFTP", "RDP", "HTTPS", "Other"] },
    port,
    { key: "sshKey", label: "SSH private key", input: "private" },
    { key: "sshPassphrase", label: "Key passphrase", input: "private" },
  ],
  database: [
    expires,
    { key: "engine", label: "Engine", options: ["PostgreSQL", "MySQL", "MariaDB", "SQL Server", "MongoDB", "Other"] },
    { key: "database", label: "Database name" },
    port,
    { key: "tls", label: "SSL/TLS", options: ["Required", "Disabled"] },
  ],
  wifi: [
    expires,
    { key: "security", label: "Security", options: ["WPA/WPA2 Personal", "WPA3 Personal", "WEP", "Other"] },
  ],
  "api-key": [
    expires,
    { key: "permissions", label: "Permissions" },
  ],
};

export const MAX_CUSTOM_FIELDS = 10;

export function detailProblem({
  type, environment, details, customFields,
}: Pick<ItemData, "type" | "environment" | "details" | "customFields">) {
  if (customFields !== undefined) {
    if (!Array.isArray(customFields) || customFields.length > MAX_CUSTOM_FIELDS) {
      return "Use up to 10 custom fields.";
    }
    const labels = new Set<string>();
    for (const field of customFields) {
      if (typeof field?.label !== "string" || !field.label.trim() || field.label.length > 60 ||
          typeof field.value !== "string" || !field.value || field.value.length > 500) {
        return "Each custom field needs a label and a value.";
      }
      const label = field.label.trim().toLowerCase();
      if (labels.has(label)) return "Give each custom field a different label.";
      labels.add(label);
    }
  }
  if (environment !== undefined && environment !== "" && !environments.includes(environment)) {
    return "Choose a valid environment.";
  }
  if (details === undefined) return null;
  if (!details || typeof details !== "object" || Array.isArray(details)) return "Invalid details.";
  for (const [key, value] of Object.entries(details)) {
    const field = fields[type].find(entry => entry.key === key);
    if (!field || typeof value !== "string") return "Invalid details.";
    if (!value) continue;
    if (value.length > (field.input === "private" ? 8192 : 250)) return `${field.label} is too long.`;
    if (field.options && !field.options.includes(value)) return `Choose a valid ${field.label}.`;
    if (key === "port" && (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > 65535)) {
      return "Enter a port between 1 and 65535.";
    }
    if (field.input === "date" && (!/^\d{4}-\d\d-\d\d$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) {
      return "Enter a valid expiration date.";
    }
  }
  return null;
}

export function connectionUri(item: ItemData) {
  const { address, username, secret, details } = item;
  if (item.type !== "database" || !details?.database || !username ||
      !/^[a-zA-Z0-9.-]+$/.test(address) || detailProblem(item)) return null;
  const { engine, database, port, tls } = details;
  const scheme = engine === "PostgreSQL" ? "postgresql" : engine === "MySQL" ? "mysql" : null;
  if (!scheme || database === "." || database === "..") return null;
  const mode = tls === "Required" ? "require" : "disable";
  const query = !tls ? "" : scheme === "postgresql" ? "?sslmode=" + mode
    : "?ssl-mode=" + (tls === "Required" ? "REQUIRED" : "DISABLED");
  const encode = encodeURIComponent;
  return `${scheme}://${encode(username)}:${encode(secret)}@${address}${port ? ":" + port : ""}/${encode(database)}${query}`;
}

/**
 * People paste this into a terminal, and a teammate may have typed the address. So only plain names
 * are allowed: nothing a shell would run, and nothing ssh would read as an option.
 */
export function sshCommand(item: ItemData) {
  const { address, username, details } = item;
  if (item.type !== "server" || !["", "SSH"].includes(details?.protocol ?? "") || detailProblem(item)) return null;
  const host = /^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(address) || /^(?=.*:.*:)[a-fA-F0-9:.]+$/.test(address);
  if (!host || (username && !/^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(username))) return null;
  return `ssh ${details?.port ? `-p ${details.port} ` : ""}${username ? `${username}@` : ""}${address}`;
}

export function wifiPayload(item: ItemData) {
  if (item.type !== "wifi" || !item.address) return null;
  const security = item.details?.security;
  const mode = security === "WPA/WPA2 Personal" ? "WPA" : security === "WEP" ? "WEP"
    : security === "WPA3 Personal" ? "SAE" : null;
  const escape = (text: string) => text.replace(/[\\;,:"]/g, "\\$&");
  return mode ? `WIFI:T:${mode};S:${escape(item.address)};P:${escape(item.secret)};;` : null;
}
