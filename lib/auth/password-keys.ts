import "server-only";
import { KDF, type KdfParams } from "@/lib/crypto/keys";
import { isKey, isSealed } from "@/lib/input";
import { hashAuthKey } from "./secrets";

/** What the browser makes from a new master password. The password itself is never sent. */
export type PasswordKeys = {
  kdfSalt: string;
  /** What the browser really used. Storing anything else would make the password stop working. */
  kdf: KdfParams;
  authKey: string;
  wrappedAccountKey: string;
};

export const hasPasswordKeys = (input: PasswordKeys) =>
  isKey(input.kdfSalt, 16) &&
  input.kdf?.memory === KDF.memory &&
  input.kdf.iterations === KDF.iterations &&
  input.kdf.parallelism === KDF.parallelism &&
  isKey(input.authKey, 32) &&
  isSealed(input.wrappedAccountKey, 200);

export const passwordColumns = (input: PasswordKeys) => ({
  kdfSalt: input.kdfSalt,
  kdfMemory: KDF.memory,
  kdfIterations: KDF.iterations,
  kdfParallelism: KDF.parallelism,
  authHash: hashAuthKey(input.authKey),
  wrappedAccountKey: input.wrappedAccountKey,
});
