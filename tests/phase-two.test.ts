import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBackup, openBackup, prepareRestore, MAX_BACKUP_BYTES } from "../lib/crypto/backup.ts";
import { createAccountKeys, randomBytes, toBase64Url } from "../lib/crypto/keys.ts";
import { openVault, readItem, type Item } from "../lib/crypto/vault.ts";
import { daysUntil, reminders, versionUpdate } from "../lib/versions.ts";

const sample: Item = {
  id: crypto.randomUUID(), spaceId: crypto.randomUUID(), updatedAt: 3, lastUsedAt: 4,
  secretChangedAt: 1, secret: crypto.randomUUID(), type: "login", name: "Synthetic sample",
  username: "", address: "", notes: "Example note", details: { expires: "2028-02-29" },
  environment: "Staging", customFields: [{ label: "Ticket", value: "Sample value" }],
};

test("metadata edits preserve history, changes cap it at five and restore preserves the displaced value", () => {
  let item = sample;
  for (let i = 2; i <= 8; i++) {
    const secret = crypto.randomUUID();
    item = { ...item, ...versionUpdate(item, secret, i), secret };
  }
  assert.deepEqual(item.versions?.map(row => row.changedAt), [7, 6, 5, 4, 3]);
  const same = versionUpdate(item, item.secret, 9);
  assert.equal(same.secretChangedAt, 8);
  assert.ok(same.versions === item.versions);
  const restored = versionUpdate(item, item.versions![2].secret, 10);
  assert.ok(restored.versions?.[0].secret === item.secret);
  assert.equal(restored.secretChangedAt, 10);
  for (const versions of [null, {}, [null], [{}], Array(6).fill(item.versions![0])]) {
    assert.throws(() => readItem(JSON.stringify({ ...sample, versions })));
  }
});

test("expiration uses local calendar days, leap days and an inclusive 30 day window", () => {
  const today = new Date(2028, 1, 28, 23, 59);
  assert.equal(daysUntil("2028-03-01", today), 2);
  const rows = ["2028-03-30", "2028-03-29", "2028-02-29", "2028-02-28", "", "2028-02-27"]
    .map(expires => ({ ...sample, details: { expires } }));
  assert.deepEqual(reminders(rows, today).map(row => row.days), [-1, 0, 1, 30]);
  assert.deepEqual(reminders([{ ...sample, details: undefined }], today), []);
});

test("backup authenticates the file and restores full items with fresh IDs and a new account key", async () => {
  const password = toBase64Url(randomBytes(24));
  const entry = { ...sample, versions: [{ secret: crypto.randomUUID(), changedAt: 1 }] };
  const file = await makeBackup("Sample space", [entry], password);
  for (const text of [entry.secret, entry.name, entry.versions[0].secret, entry.notes, password]) {
    assert.ok(!file.includes(text));
  }
  const offset = file.lastIndexOf(".") + 4;
  const damaged = file.slice(0, offset) + (file[offset] === "A" ? "B" : "A") + file.slice(offset + 1);
  for (const bad of [damaged, file + ".extra", "bad", "x".repeat(MAX_BACKUP_BYTES + 1)]) {
    await assert.rejects(openBackup(bad, password));
  }
  await assert.rejects(openBackup(file, crypto.randomUUID()));
  await assert.rejects(makeBackup("Sample", [sample], "short"));
  const archive = await openBackup(file, password);
  assert.equal(archive.name, "Sample space");
  assert.ok(!("id" in archive.items[0]) && !("spaceId" in archive.items[0]));
  const { upload, accountKey } = await createAccountKeys(crypto.randomUUID());
  const payload = await prepareRestore(archive, "New space", accountKey, upload.userId);
  assert.notEqual(payload.id, entry.spaceId);
  assert.notEqual(payload.restore.items[0].id, entry.id);
  assert.ok(!JSON.stringify(payload).includes(entry.secret));
  const vault = await openVault({
    userId: upload.userId, wrappedPrivateKey: upload.wrappedPrivateKey, contacts: [], senders: [],
    spaces: [{ id: payload.id, encryptedName: payload.encryptedName, role: "manage",
      keyVersion: 1, memberCount: 1, needsNewKey: false }],
    keys: [{ spaceId: payload.id, senderId: null, keyVersion: 1, wrappedKey: payload.wrappedKey }],
    items: payload.restore.items.map(row => ({ ...row, spaceId: payload.id, keyVersion: 1,
      updatedAt: 1, lastUsedAt: null })),
  }, accountKey);
  assert.equal(vault.spaces[0].name, "New space");
  const restored = vault.items[0];
  assert.ok(restored.secret === entry.secret && restored.versions?.[0].secret === entry.versions[0].secret);
  assert.ok(restored.customFields?.[0].value === entry.customFields?.[0].value);
  assert.equal(restored.details?.expires, entry.details?.expires);
});
