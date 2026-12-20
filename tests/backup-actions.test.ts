import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db, jar, key, person, schema } from "./server-actions.ts";

const { authorizeBackup, createSpace, loadVault } = await import("../app/(vault)/actions.ts");
const { items, spaceMembers, spaces } = schema;
const sealed = () => "v1." + key(12) + "." + key(32);
const payload = (userId: string) => ({
  id: randomUUID(), encryptedName: sealed(), wrappedKey: sealed(),
  restore: { userId, items: [{ id: randomUUID(), encryptedData: sealed() }] },
});

test("restore binds a new private space to the current account and checks the entire upload", async () => {
  const user = await person();
  const input = payload(user.id);
  assert.equal((await createSpace(payload(randomUUID()))).ok, false);
  const bad = payload(user.id);
  bad.restore.items.push({ id: randomUUID(), encryptedData: "" });
  assert.equal((await createSpace(bad)).ok, false);
  assert.equal(await db.$count(spaces, eq(spaces.id, bad.id)), 0);
  const duplicate = payload(user.id);
  duplicate.restore.items.push(duplicate.restore.items[0]);
  assert.equal((await createSpace(duplicate)).ok, false);
  assert.ok((await createSpace(input)).ok);
  assert.equal((await createSpace(input)).ok, false);
  assert.equal(await db.$count(spaceMembers, eq(spaceMembers.spaceId, input.id)), 1);
  const vault = await loadVault();
  assert.equal(vault?.spaces.find(row => row.id === input.id)?.role, "manage");
  assert.equal(vault?.items.filter(row => row.spaceId === input.id).length, 1);
  assert.equal(await user.logged("backup_restored"), 1);
  jar.clear();
  assert.equal((await createSpace(payload(user.id))).ok, false);
});

test("backup authorization checks live role, membership expiry, key version and active item versions", async () => {
  const user = await person();
  const input = payload(user.id);
  assert.ok((await createSpace(input)).ok);
  const snapshot = (await loadVault())!.items.map(({ id, updatedAt }) => ({ id, updatedAt }));
  const allowed = async () => (await authorizeBackup(input.id, 1, snapshot)).ok;
  assert.ok(await allowed());
  assert.equal((await authorizeBackup(input.id, 2, snapshot)).ok, false);
  assert.equal((await authorizeBackup(input.id, 1, [{ ...snapshot[0], updatedAt: 1 }])).ok, false);
  const extra = randomUUID();
  await db.insert(items).values({ id: extra, spaceId: input.id, keyVersion: 1, encryptedData: sealed() });
  assert.equal(await allowed(), false);
  await db.update(items).set({ trashedAt: new Date() }).where(eq(items.id, extra));
  assert.ok(await allowed());
  for (const role of ["view", "edit"] as const) {
    await db.update(spaceMembers).set({ role }).where(eq(spaceMembers.spaceId, input.id));
    assert.equal(await allowed(), false);
  }
  await db.update(spaceMembers).set({ role: "manage", expiresAt: new Date(1) })
    .where(eq(spaceMembers.spaceId, input.id));
  assert.equal(await allowed(), false);
  await db.delete(spaceMembers).where(eq(spaceMembers.spaceId, input.id));
  assert.equal(await allowed(), false);
  assert.equal(await user.logged("backup_authorized"), 2);
  jar.clear();
  assert.equal(await allowed(), false);
});
