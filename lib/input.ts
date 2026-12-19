// Checks for values sent to Server Actions, which can be anything whatever their type says.

export const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

export const isId = (value: unknown): value is string =>
  isText(value, 36) && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

/** Exactly this many bytes, in base64url. */
export const isKey = (value: unknown, bytes: number): value is string =>
  isText(value, 100) && /^[\w-]+$/.test(value) && Buffer.from(value, "base64url").length === bytes;

export function cleanEmail(value: unknown) {
  if (!isText(value, 254)) return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Something encrypted by `encrypt` in lib/crypto/keys.ts. */
export const isSealed = (value: unknown, max: number): value is string =>
  isText(value, max) && /^v1\.[\w-]{16}\.[\w-]{22,}$/.test(value);
