import type { ItemData } from "./items.ts";

export const MAX_SSH_KEY = 8192;

/** SSH programs refuse a key without a line break at the end, which copying often loses. */
export function cleanSshKey(text: string) {
  const key = text.replace(/\r\n?/g, "\n").trim();
  return key && `${key}\n`;
}

/** Catches the wrong file or a cut-off copy. It cannot tell whether a server accepts the key. */
export function sshKeyProblem(text: string): string | null {
  const key = cleanSshKey(text);
  if (key.length > MAX_SSH_KEY) return "This key is too long.";
  if (/^(ssh-|ecdsa-|sk-)|^-{4,5} ?BEGIN [A-Z0-9 ]*PUBLIC KEY/.test(key)) {
    return "This is the public key. Use the private key: the file with the same name, without .pub at the end.";
  }
  // PuTTY's own format, saved as a .ppk file.
  if (key.startsWith("PuTTY-User-Key-File-")) {
    return /^Private-MAC: \w+$/m.test(key) ? null : "Part of this key is missing. Copy the whole file.";
  }
  const start = /^-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----\n/.exec(key);
  if (!start) {
    return "This doesn’t look like an SSH private key. It should start with “-----BEGIN”.";
  }
  return key.endsWith(`\n-----END ${start[1]}-----\n`)
    ? null
    : "Part of this key is missing. Copy the whole file, with its first and last lines.";
}

/** A server can have an SSH key instead of a password. Everything else needs its secret. */
export const canSignIn = ({ secret, details }: Pick<ItemData, "secret" | "details">) =>
  Boolean(secret || details?.sshKey);
