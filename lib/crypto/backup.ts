import { MAX_BACKUP_ITEMS, type ItemData } from "../items.ts";
import { dataOf, readItem, sealItem, sealNewSpace, type Item } from "./vault.ts";
import {
  decrypt, derivePasswordKeys, encrypt, fromBase64Url, MIN_PASSWORD_LENGTH, randomBytes, toBase64Url,
} from "./keys.ts";

// These parameters belong to the file format. Never accept work factors from a file.
const FORMAT = "lokso-backup-v1";
const PARAMS = { memory: 65536, iterations: 3, parallelism: 1 };
export const MAX_BACKUP_BYTES = 4_000_000;
export type Archive = { name: string; saved: number; items: ItemData[] };

export async function makeBackup(name: string, items: Item[], password: string) {
  if (password.trim().length < MIN_PASSWORD_LENGTH || !items.length || items.length > MAX_BACKUP_ITEMS) {
    throw new Error("Invalid backup input");
  }
  const salt = toBase64Url(randomBytes(16));
  const { wrappingKey } = await derivePasswordKeys(password, salt, PARAMS);
  const archive: Archive = { name, saved: Date.now(), items: items.map(dataOf) };
  const bytes = new TextEncoder().encode(JSON.stringify(archive));
  try {
    const ciphertext = await encrypt(wrappingKey, bytes, FORMAT, salt);
    const file = [FORMAT, salt, ciphertext].join(".");
    if (file.length > MAX_BACKUP_BYTES) throw new Error("Backup too large");
    return file;
  } finally {
    bytes.fill(0);
  }
}

export async function openBackup(file: string, password: string): Promise<Archive> {
  if (file.length > MAX_BACKUP_BYTES) throw new Error("Backup too large");
  const [format, salt, version, nonce, payload, extra] = file.split(".", 6);
  if (format !== FORMAT || extra !== undefined || version !== "v1" ||
      salt?.length !== 22 || nonce?.length !== 16 || !payload || payload.length < 22 ||
      [salt, nonce, payload].some(value => !/^[\w-]+$/.test(value) ||
        toBase64Url(fromBase64Url(value)) !== value)) throw new Error("Invalid backup");
  const { wrappingKey } = await derivePasswordKeys(password, salt, PARAMS);
  const bytes = await decrypt(wrappingKey, [version, nonce, payload].join("."), FORMAT, salt);
  try {
    const archive = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as Archive;
    if (typeof archive?.name !== "string" || !archive.name.trim() || archive.name.length > 256 ||
        !Number.isSafeInteger(archive.saved) || archive.saved < 0 || archive.saved > 8640000000000000 ||
        !Array.isArray(archive.items) || !archive.items.length || archive.items.length > MAX_BACKUP_ITEMS) {
      throw new Error("Invalid archive");
    }
    return {
      name: archive.name,
      saved: archive.saved,
      items: archive.items.map(row => {
        const item = readItem(JSON.stringify(row));
        // Anything the vault can open is restored: one odd entry must not lose all the others.
        if (typeof item.type !== "string") throw new Error("Invalid entry");
        return item;
      }),
    };
  } finally {
    bytes.fill(0);
  }
}

export async function prepareRestore(archive: Archive, name: string, accountKey: CryptoKey, userId: string) {
  const { space, upload } = await sealNewSpace(name.trim(), accountKey, userId);
  const items: { id: string; encryptedData: string }[] = [];
  for (const data of archive.items) {
    const { id, encryptedData } = await sealItem(data, space);
    if (encryptedData.length > 100_000) throw new Error("Entry too large");
    items.push({ id, encryptedData });
  }
  return { ...upload, restore: { userId, items } };
}
