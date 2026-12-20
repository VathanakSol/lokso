import type { Environment } from "./item-details.ts";

/** How many items an import saves in one request. */
export const IMPORT_BATCH = 200;
export const MAX_BACKUP_ITEMS = 10_000;

export type ItemType = "login" | "server" | "database" | "wifi" | "api-key";

/** What gets encrypted. `secretChangedAt` is inside so the server cannot tell how old it is. */
export type ItemData = {
  type: ItemType;
  name: string;
  address: string;
  username: string;
  secret: string;
  notes: string;
  environment?: Environment;
  customFields?: { label: string; value: string }[];
  details?: Record<string, string>;
  tags?: string;
  /** Setup key for 6-digit login codes. Missing on items saved before this existed. */
  totpKey?: string;
  secretChangedAt: number;
  /** When a server's SSH key was last changed. Missing if it never was. */
  keyChangedAt?: number;
  versions?: { secret: string; changedAt: number }[];
};

export const ITEM_TYPES: Record<
  ItemType,
  { title: string; description: string; address: string; username: string | null; secret: string }
> = {
  login: {
    title: "Website or app login",
    description: "Username and password for a site or system",
    address: "Login URL",
    username: "Username or email",
    secret: "Password",
  },
  server: {
    title: "Server",
    description: "An IP address, username, and a password or SSH key",
    address: "IP address or host name",
    username: "Username",
    secret: "Password",
  },
  database: {
    title: "Database",
    description: "A server address, username and password",
    address: "Server address",
    username: "Username",
    secret: "Password",
  },
  wifi: {
    title: "Wi-Fi",
    description: "A network name and its password",
    address: "Network name (SSID)",
    username: null,
    secret: "Password",
  },
  "api-key": {
    title: "API key",
    description: "A key or token that a system uses",
    address: "API endpoint",
    username: null,
    secret: "Key",
  },
};
