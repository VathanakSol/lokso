import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

type Purpose = "auth-hash" | "unknown-salt" | "rate-limit" | "totp" | "backup-code" | "reset-code" | "known-browser";

function serverKey(purpose: Purpose): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set to at least 32 characters. See .env.example.");
  }
  return Buffer.from(hkdfSync("sha256", secret, "", `secret-key:server:v1:${purpose}`, 32));
}

const hmac = (purpose: Purpose, value: string) =>
  createHmac("sha256", serverKey(purpose)).update(value).digest();

// Sign-in proofs are already stretched with Argon2id in the browser (or are 160-bit random),
// so a keyed hash is enough here.
export const hashAuthKey = (authKey: string) => hmac("auth-hash", authKey).toString("base64url");

export const authKeyMatches = (authKey: string, hash: string) =>
  timingSafeEqual(hmac("auth-hash", authKey), Buffer.from(hash, "base64url"));

export const hashBackupCode = (userId: string, code: string) =>
  hmac("backup-code", `${userId}:${code}`).toString("base64url");

export const hashResetCode = (userId: string, code: string) =>
  hmac("reset-code", `${userId}:${code}`).toString("base64url");

/**
 * For a cookie. Only the server can make one, and it does not show whose it is. A new password or
 * phone makes the old ones useless, so an intruder's browser does not stay known.
 */
export const browserMark = (userId: string, credentialVersion: number) =>
  hmac("known-browser", `${userId}:${credentialVersion}`).toString("base64url");

/** A stable made-up salt, so unknown emails look the same as known ones. */
export const saltForUnknownEmail = (email: string) =>
  hmac("unknown-salt", email).subarray(0, 16).toString("base64url");

export const rateLimitKey = (action: string, subject: string) =>
  `${action}:${hmac("rate-limit", subject).toString("base64url")}`;

export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashSessionToken = (token: string) =>
  createHash("sha256").update(token).digest("base64url");

export function sealTotpSecret(secret: Uint8Array, userId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", serverKey("totp"), iv).setAAD(Buffer.from(userId));
  const sealed = Buffer.concat([cipher.update(secret), cipher.final(), cipher.getAuthTag()]);
  return `v1.${iv.toString("base64url")}.${sealed.toString("base64url")}`;
}

export function openTotpSecret(value: string, userId: string): Buffer {
  const [, iv, sealed] = value.split(".").map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", serverKey("totp"), iv, { authTagLength: 16 })
    .setAAD(Buffer.from(userId))
    .setAuthTag(sealed.subarray(-16));
  return Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
}
