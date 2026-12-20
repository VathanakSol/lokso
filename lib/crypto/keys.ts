// Account keys. Runs in the browser; the server must never see the password, the account key
// or the recovery key. See the "Key design" section of CLAUDE.md.
import { argon2id } from "hash-wasm";
import { createKeyPair } from "./identity.ts";

export type KdfParams = { memory: number; iterations: number; parallelism: number };

/** For new passwords. This can go up: older accounts keep their own until they change password. */
export const KDF: KdfParams = { memory: 64 * 1024, iterations: 3, parallelism: 1 };
/** The weakest ever used. Do not raise it with KDF, or older accounts can no longer sign in. */
const MIN_KDF = { memory: 64 * 1024, iterations: 3 };
export const MIN_PASSWORD_LENGTH = 12;

export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
export const randomBytes = (length: number): Bytes =>
  crypto.getRandomValues(new Uint8Array(length));

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function fromBase64Url(text: string): Bytes {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

// --- Authenticated encryption: "v1.<nonce>.<ciphertext>", bound to a purpose and an owner ---

export const context = (purpose: string, id: string) =>
  encoder.encode(`secret-key:v1:${purpose}:${id}`);

export async function encrypt(key: CryptoKey, data: Bytes, purpose: string, id: string) {
  const iv = randomBytes(12);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: context(purpose, id) },
    key,
    data,
  );
  return `v1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`;
}

export async function decrypt(key: CryptoKey, value: string, purpose: string, id: string) {
  const [version, iv, sealed] = value.split(".");
  if (version !== "v1" || !iv || !sealed) throw new Error("Unknown ciphertext format");
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv), additionalData: context(purpose, id) },
    key,
    fromBase64Url(sealed),
  );
  return new Uint8Array(data);
}

/** Only space keys are extractable, because sharing has to encrypt them again for someone else. */
export const importAesKey = (raw: Bytes, extractable = false) =>
  crypto.subtle.importKey("raw", raw, "AES-GCM", extractable, ["encrypt", "decrypt"]);

// --- Splitting one secret into a sign-in proof and a separate encryption key ---

async function splitSecret(secret: Bytes, kind: "password" | "recovery" | "device") {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const derive = async (use: string) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: new Uint8Array(32),
          info: encoder.encode(`secret-key:v1:${kind}:${use}`),
        },
        base,
        256,
      ),
    );
  return {
    authKey: toBase64Url(await derive("auth")),
    wrappingKey: await importAesKey(await derive("wrap")),
  };
}

export async function derivePasswordKeys(password: string, salt: string, params: KdfParams) {
  // The server supplies these, so refuse values that would make the password easier to guess.
  if (
    params.memory < MIN_KDF.memory ||
    params.iterations < MIN_KDF.iterations ||
    fromBase64Url(salt).length < 16
  ) {
    throw new Error("Key settings are too weak");
  }
  const stretched = await argon2id({
    password: password.normalize("NFKC"),
    salt: fromBase64Url(salt),
    memorySize: params.memory,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: 32,
    outputType: "binary",
  });
  return splitSecret(new Uint8Array(stretched), "password");
}

// --- Recovery key: 160 random bits, written in Crockford base32 (no I, L, O or U) ---

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Groups of four characters, for something people read out or type. */
export function readableCode(bytes: Bytes): string {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return bits
    .match(/.{5}/g)!
    .map((chunk) => ALPHABET[parseInt(chunk, 2)])
    .join("")
    .match(/.{4}/g)!
    .join("-");
}

export const cleanCode = (text: string) =>
  text.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replaceAll("O", "0");

function parseRecoveryKey(text: string): Bytes | null {
  const clean = cleanCode(text);
  if (clean.length !== 32 || [...clean].some((char) => !ALPHABET.includes(char))) return null;
  const bits = [...clean]
    .map((char) => ALPHABET.indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  return Uint8Array.from(bits.match(/.{8}/g)!, (byte) => parseInt(byte, 2));
}

export async function deriveRecoveryKeys(recoveryKey: string) {
  const bytes = parseRecoveryKey(recoveryKey);
  return bytes && splitSecret(bytes, "recovery");
}

// --- Account key ---

export async function wrapForPassword(accountKey: Bytes, password: string, userId: string) {
  const kdfSalt = toBase64Url(randomBytes(16));
  const { authKey, wrappingKey } = await derivePasswordKeys(password, kdfSalt, KDF);
  return {
    kdfSalt,
    kdf: KDF,
    authKey,
    wrappedAccountKey: await encrypt(wrappingKey, accountKey, "account-key:password", userId),
  };
}

export async function wrapForNewRecoveryKey(accountKey: Bytes, userId: string) {
  const bytes = randomBytes(20);
  const { authKey, wrappingKey } = await splitSecret(bytes, "recovery");
  return {
    recoveryKey: readableCode(bytes),
    recoveryAuthKey: authKey,
    recoveryWrappedAccountKey: await encrypt(
      wrappingKey,
      accountKey,
      "account-key:recovery",
      userId,
    ),
  };
}

/** Everything a new account needs. Only `recoveryKey` and `accountKey` must stay in the browser. */
export async function createAccountKeys(password: string) {
  const userId = crypto.randomUUID();
  const raw = randomBytes(32);
  const accountKey = await importAesKey(raw);

  const { recoveryKey, ...recovery } = await wrapForNewRecoveryKey(raw, userId);
  return {
    accountKey,
    recoveryKey,
    upload: {
      userId,
      ...(await wrapForPassword(raw, password, userId)),
      ...recovery,
      ...(await createKeyPair(accountKey, userId)),
    },
  };
}

export async function openAccountKey(wrappingKey: CryptoKey, wrapped: string, userId: string) {
  return importAesKey(await decrypt(wrappingKey, wrapped, "account-key:password", userId));
}

/** For changing the master password. Fails if `wrappingKey` is not from the current one. */
export async function rewrapForPassword(
  wrappingKey: CryptoKey,
  wrapped: string,
  userId: string,
  newPassword: string,
) {
  const accountKey = await decrypt(wrappingKey, wrapped, "account-key:password", userId);
  return wrapForPassword(accountKey, newPassword, userId);
}

/** Another copy of the account key, opened by a secret that this device's passkey gives out. */
export async function wrapForDevice(
  wrappingKey: CryptoKey,
  wrapped: string,
  userId: string,
  deviceSecret: Bytes,
) {
  const accountKey = await decrypt(wrappingKey, wrapped, "account-key:password", userId);
  const device = await splitSecret(deviceSecret, "device");
  return encrypt(device.wrappingKey, accountKey, "account-key:device", userId);
}

export async function openAccountKeyForDevice(deviceSecret: Bytes, wrapped: string, userId: string) {
  const { wrappingKey } = await splitSecret(deviceSecret, "device");
  return importAesKey(await decrypt(wrappingKey, wrapped, "account-key:device", userId));
}

/** Returns raw bytes, because recovery has to wrap the key again with a new password. */
export function openAccountKeyForRecovery(wrappingKey: CryptoKey, wrapped: string, userId: string) {
  return decrypt(wrappingKey, wrapped, "account-key:recovery", userId);
}
