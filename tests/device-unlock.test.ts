import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createAccountKeys, decrypt, derivePasswordKeys, encrypt, KDF, openAccountKey,
  openAccountKeyForDevice, randomBytes, wrapForDevice,
} from "../lib/crypto/keys.ts";
import { forgetOldDeviceUnlock, parseDeviceUnlock, saveDeviceUnlock } from "../lib/device-unlock.ts";

const PASSWORD = "correct horse battery staple";
const { upload } = await createAccountKeys(PASSWORD);
const { userId, wrappedAccountKey } = upload;
const { wrappingKey } = await derivePasswordKeys(PASSWORD, upload.kdfSalt, KDF);
const secret = randomBytes(32);
const wrapped = await wrapForDevice(wrappingKey, wrappedAccountKey, userId, secret);

test("the device's secret opens the same account key as the password", async () => {
  const byPassword = await openAccountKey(wrappingKey, wrappedAccountKey, userId);
  const byDevice = await openAccountKeyForDevice(secret, wrapped, userId);
  assert.equal(byDevice.extractable, false);
  const note = await encrypt(byPassword, new TextEncoder().encode("hello"), "test", userId);
  assert.equal(new TextDecoder().decode(await decrypt(byDevice, note, "test", userId)), "hello");
});

test("another secret, another person or another copy opens nothing", async () => {
  await assert.rejects(openAccountKeyForDevice(randomBytes(32), wrapped, userId));
  await assert.rejects(openAccountKeyForDevice(secret, wrapped, crypto.randomUUID()));
  await assert.rejects(openAccountKeyForDevice(secret, wrappedAccountKey, userId));
  await assert.rejects(openAccountKey(wrappingKey, wrapped, userId));
});

test("it cannot be turned on with a wrong master password", async () => {
  const wrong = await derivePasswordKeys(PASSWORD + "!", upload.kdfSalt, KDF);
  await assert.rejects(wrapForDevice(wrong.wrappingKey, wrappedAccountKey, userId, secret));
});

test("a copy made with an older master password is forgotten, for that person only", () => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, {
    window: new EventTarget(),
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    },
  });
  const saved = { credentialId: "a", salt: "b", wrappedAccountKey: "c", passwordSalt: "old" };
  saveDeviceUnlock("dara", saved);
  saveDeviceUnlock("sokha", saved);
  assert.equal(forgetOldDeviceUnlock("dara", "old"), false);
  assert.equal(kept.size, 2);
  assert.equal(forgetOldDeviceUnlock("dara", "new"), true);
  assert.deepEqual([...kept.keys()], ["secret-key-device-unlock:sokha"]);
  assert.equal(forgetOldDeviceUnlock("dara", "new"), false);
});

test("a damaged setting counts as off", () => {
  const saved = { credentialId: "a", salt: "b", wrappedAccountKey: "c", passwordSalt: "d" };
  assert.deepEqual(parseDeviceUnlock(JSON.stringify(saved)), saved);
  for (const bad of [null, "", "not json", "null", "[]", "1", JSON.stringify({ ...saved, salt: 1 })]) {
    assert.equal(parseDeviceUnlock(bad), null);
  }
});
