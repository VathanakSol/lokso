// What a copy of an item keeps. Runs in the browser, on data that is already decrypted.
import type { ItemData } from "@/lib/items";

/**
 * Details that only describe where and how to connect. Anything else, such as an SSH key,
 * its passphrase or backup codes, may be secret and is left out of a copy.
 * Never add a key here that can hold a token, code or key: copies must not reuse secrets.
 */
const SAFE_DETAILS = ["port", "database", "engine", "protocol", "tls", "accountId", "recoveryEmail"];

/**
 * An address without the parts that can carry a secret: a password before `@`
 * (`https://user:token@host`, `user:pass@host`), a query (`?api_key=…`) or a fragment (`#token`).
 * A plain `user@host`, such as for SSH, is kept: a username alone is not a secret.
 */
export function addressWithoutSecrets(address: string) {
  const text = address.trim();
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(text);
  if (scheme) {
    try {
      const url = new URL(text);
      if (!url.username && !url.password && !url.search && !url.hash) return text;
      return `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}`;
    } catch {
      // Not a URL after all: fall through and remove the risky parts by hand.
    }
  }
  const [beforeQuery] = text.split(/[?#]/);
  const rest = scheme ? beforeQuery.slice(scheme[0].length) : beforeQuery;
  // Anything like "name:secret@" before the host. Without a colon it is only a username.
  const cleaned = rest.replace(/^[^/@\s]*:[^/@\s]*@/, "");
  return (scheme ? scheme[0] : "") + cleaned;
}

/**
 * A starting point for a new item made from an old one. The password, login code, notes, SSH key,
 * version history and the values of custom fields are never copied, so the copy cannot quietly
 * reuse a secret: the person has to make or type a new one.
 */
export function duplicateOf(item: ItemData) {
  const details = Object.fromEntries(
    Object.entries(item.details ?? {}).filter(([key, value]) => SAFE_DETAILS.includes(key) && value),
  );
  return {
    name: `${item.name} (copy)`.slice(0, 200),
    address: addressWithoutSecrets(item.address),
    username: item.username,
    secret: "",
    environment: item.environment ?? "",
    details,
    customFields: (item.customFields ?? []).map(({ label }) => ({ label, value: "" })),
    tags: item.tags ?? "",
    notes: "",
    totpKey: "",
  };
}
