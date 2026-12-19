import assert from "node:assert/strict";
import { test } from "node:test";
import {
  context,
  createAccountKeys,
  derivePasswordKeys,
  deriveRecoveryKeys,
  KDF,
  openAccountKey,
  openAccountKeyForRecovery,
  rewrapForPassword,
  wrapForPassword,
} from "../lib/crypto/keys.ts";

const PASSWORD = "correct horse battery staple";
const { upload, recoveryKey } = await createAccountKeys(PASSWORD);
const right = await derivePasswordKeys(PASSWORD, upload.kdfSalt, KDF);

test("the right password opens the account key and repeats the sign-in proof", async () => {
  assert.equal(right.authKey, upload.authKey);
  const key = await openAccountKey(right.wrappingKey, upload.wrappedAccountKey, upload.userId);
  assert.equal(key.extractable, false);
});

test("a wrong password fails", async () => {
  const wrong = await derivePasswordKeys(PASSWORD + "!", upload.kdfSalt, KDF);
  assert.notEqual(wrong.authKey, upload.authKey);
  await assert.rejects(openAccountKey(wrong.wrappingKey, upload.wrappedAccountKey, upload.userId));
});

test("changed ciphertext fails", async () => {
  const [version, iv, sealed] = upload.wrappedAccountKey.split(".");
  const changed = [version, iv, (sealed[0] === "A" ? "B" : "A") + sealed.slice(1)].join(".");
  await assert.rejects(openAccountKey(right.wrappingKey, changed, upload.userId));
});

test("a key cannot be moved to another user", async () => {
  await assert.rejects(
    openAccountKey(right.wrappingKey, upload.wrappedAccountKey, crypto.randomUUID()),
  );
});

test("the recovery key opens the same account key, however it is typed", async () => {
  const typed = recoveryKey.toLowerCase().replaceAll("-", " ").replaceAll("0", "o");
  const recovery = await deriveRecoveryKeys(typed);
  assert.ok(recovery);
  assert.equal(recovery.authKey, upload.recoveryAuthKey);
  const raw = await openAccountKeyForRecovery(
    recovery.wrappingKey,
    upload.recoveryWrappedAccountKey,
    upload.userId,
  );
  const renewed = await wrapForPassword(raw, "a brand new password", upload.userId);
  const keys = await derivePasswordKeys("a brand new password", renewed.kdfSalt, KDF);
  await openAccountKey(keys.wrappingKey, renewed.wrappedAccountKey, upload.userId);
});

test("changing the password keeps the same account key and drops the old password", async () => {
  const { userId, wrappedAccountKey, recoveryWrappedAccountKey } = upload;
  const next = "a different long password";
  const changed = await rewrapForPassword(right.wrappingKey, wrappedAccountKey, userId, next);
  assert.deepEqual(Object.keys(changed).sort(), ["authKey", "kdf", "kdfSalt", "wrappedAccountKey"]);
  assert.notEqual(changed.kdfSalt, upload.kdfSalt);
  assert.notEqual(changed.authKey, upload.authKey);
  await assert.rejects(openAccountKey(right.wrappingKey, changed.wrappedAccountKey, userId));

  const keys = await derivePasswordKeys(next, changed.kdfSalt, KDF);
  const recovery = await deriveRecoveryKeys(recoveryKey);
  const raw = await openAccountKeyForRecovery(recovery!.wrappingKey, recoveryWrappedAccountKey, userId);
  const iv = new Uint8Array(12);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await openAccountKey(keys.wrappingKey, changed.wrappedAccountKey, userId),
    new Uint8Array([7]),
  );
  const original = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, original, sealed);
  assert.deepEqual(new Uint8Array(opened), new Uint8Array([7]));

  const wrong = await derivePasswordKeys(PASSWORD + "!", upload.kdfSalt, KDF);
  await assert.rejects(rewrapForPassword(wrong.wrappingKey, wrappedAccountKey, userId, next));
});

test("an incomplete recovery key is refused", async () => {
  assert.equal(await deriveRecoveryKeys(recoveryKey.slice(0, -1)), null);
});

test("weak settings from the server are refused", async () => {
  await assert.rejects(derivePasswordKeys(PASSWORD, upload.kdfSalt, { ...KDF, memory: 1024 }));
});

test("nothing uploaded contains the password or recovery key", () => {
  const sent = JSON.stringify(upload);
  assert.ok(!sent.includes(PASSWORD) && !sent.includes(recoveryKey));
});

// Made before the app was renamed from Secret Key to Lokso. The labels inside the key code still say
// secret-key: changing them would lock out every existing account.
test("keys still match the ones existing accounts use", async () => {
  const keys = await deriveRecoveryKeys("0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ");
  assert.equal(keys?.authKey, "31x7nDl3eVQBRa-r-AopffkvLXLnl-AdaYqBm6zw2yE");
  assert.equal(new TextDecoder().decode(context("purpose", "id")), "secret-key:v1:purpose:id");
});
