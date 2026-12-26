import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db, jar, key, person, schema, security } from "./server-actions.ts";

const { deleteSpace, renameSpace } = await import("../app/(vault)/shared/actions.ts");
const { createSpace } = await import("../app/(vault)/actions.ts");
const { auditEvents, items, shareLinks, spaceKeys, spaceMembers, spaces } = schema;

/** A person, and a way to act as them again. */
async function member(isAdmin = false) {
  jar.clear(); // Otherwise the new sign-in ends the session of the person before.
  const { id } = await person(isAdmin);
  const cookies = new Map(jar);
  const signIn = () => {
    jar.clear();
    for (const [name, value] of cookies) jar.set(name, value);
  };
  return { id, signIn };
}
type Member = Awaited<ReturnType<typeof member>>;
type Access = { role: "view" | "edit" | "manage"; expiresAt?: Date };

async function makeSpace(people: [Member, Access][]) {
  const spaceId = randomUUID();
  const itemId = randomUUID();
  await db.insert(spaces).values({ id: spaceId, encryptedName: "sealed" });
  for (const [{ id }, access] of people) {
    await db.insert(spaceMembers).values({ spaceId, userId: id, ...access });
    await db.insert(spaceKeys).values({ spaceId, userId: id, keyVersion: 1, wrappedKey: "sealed" });
  }
  await db.insert(items).values({ id: itemId, spaceId, keyVersion: 1, encryptedData: "sealed" });
  await db.insert(shareLinks).values({
    id: randomUUID(), itemId, createdBy: people[0][0].id, ciphertext: "sealed", maxOpens: 1,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const left = async () => [
    await db.$count(spaces, eq(spaces.id, spaceId)),
    await db.$count(spaceMembers, eq(spaceMembers.spaceId, spaceId)),
    await db.$count(spaceKeys, eq(spaceKeys.spaceId, spaceId)),
    await db.$count(items, eq(items.spaceId, spaceId)),
    await db.$count(shareLinks, eq(shareLinks.itemId, itemId)),
  ];
  return { spaceId, itemId, left };
}

const deletions = async () => {
  const page = await security.loadActivity({ kind: "changed", thisWeek: false, after: null });
  assert.ok(page);
  return page.events.filter((event) => event.action === "space_deleted");
};

test("a manager deletes a space with everything in it, and no other space", async () => {
  const manager = await member();
  const viewer = await member();
  const space = await makeSpace([[manager, { role: "manage" }], [viewer, { role: "view" }]]);
  const other = await makeSpace([[manager, { role: "manage" }]]);
  manager.signIn();
  assert.deepEqual(await deleteSpace(space.spaceId), { ok: true });
  assert.deepEqual(await space.left(), [0, 0, 0, 0, 0]);
  assert.deepEqual(await other.left(), [1, 1, 1, 1, 1]);
  assert.equal((await deleteSpace(space.spaceId)).ok, false);
});

test("nobody else can delete it, not even an admin of the team", async () => {
  const manager = await member();
  const editor = await member();
  const viewer = await member();
  const expired = await member();
  const admin = await member(true);
  const space = await makeSpace([
    [manager, { role: "manage" }],
    [editor, { role: "edit" }],
    [viewer, { role: "view" }],
    [expired, { role: "manage", expiresAt: new Date(Date.now() - 1000) }],
  ]);
  const before = await space.left();
  for (const each of [editor, viewer, expired, admin]) {
    each.signIn();
    assert.equal((await deleteSpace(space.spaceId)).ok, false);
  }
  jar.clear();
  assert.equal((await deleteSpace(space.spaceId)).ok, false);
  manager.signIn();
  assert.equal((await deleteSpace("not an id")).ok, false);
  assert.deepEqual(await space.left(), before);
  assert.equal(await db.$count(auditEvents, eq(auditEvents.spaceId, space.spaceId)), 0);
});

test("the id of a deleted space cannot be used again to read its history", async () => {
  const manager = await member();
  const removed = await member();
  const { spaceId, left } = await makeSpace([[manager, { role: "manage" }]]);
  manager.signIn();
  assert.equal((await deleteSpace(spaceId)).ok, true);
  removed.signIn();
  const sealed = () => `v1.${key(12)}.${key(48)}`;
  const create = (id: string) =>
    createSpace({ id, encryptedName: sealed(), wrappedKey: sealed() });
  assert.equal((await create(spaceId)).ok, false);
  assert.deepEqual((await left()).slice(0, 3), [0, 0, 0]);
  assert.deepEqual(await deletions(), []);
  assert.deepEqual(await create(randomUUID()), { ok: true });
});

test("removing a person counts the passwords they used that were deleted since", async () => {
  const admin = await member(true);
  const leaver = await member();
  const kept = await makeSpace([[admin, { role: "manage" }], [leaver, { role: "view" }]]);
  const gone = await makeSpace([[admin, { role: "manage" }], [leaver, { role: "view" }]]);
  const use = (actorId: string, spaceId: string, itemId: string, action: string) =>
    db.insert(auditEvents).values({ actorId, spaceId, itemId, action, source: "client" });
  await use(leaver.id, kept.spaceId, kept.itemId, "password_copied");
  // Used twice, but it is one password.
  await use(leaver.id, gone.spaceId, gone.itemId, "password_copied");
  await use(leaver.id, gone.spaceId, gone.itemId, "password_viewed");
  // Neither of these is a password the leaver used.
  await use(leaver.id, gone.spaceId, randomUUID(), "item_deleted");
  await use(admin.id, gone.spaceId, randomUUID(), "password_copied");

  admin.signIn();
  const counts = async () => {
    const departure = await security.loadDeparture(leaver.id);
    assert.ok(departure);
    const { used, usedElsewhere, usedDeleted } = departure;
    return [used.length, usedElsewhere, usedDeleted];
  };
  assert.deepEqual(await counts(), [2, 0, 0]);
  assert.equal((await deleteSpace(gone.spaceId)).ok, true);
  assert.deepEqual(await counts(), [1, 0, 1]);
  leaver.signIn();
  assert.equal(await security.loadDeparture(leaver.id), null);
});

test("everyone who lost the space sees who deleted it, once, and others do not", async () => {
  const manager = await member();
  const viewer = await member();
  const expired = await member();
  const admin = await member(true);
  const { spaceId } = await makeSpace([
    [manager, { role: "manage" }],
    [viewer, { role: "view" }],
    [expired, { role: "view", expiresAt: new Date(Date.now() - 1000) }],
  ]);
  manager.signIn();
  assert.equal((await deleteSpace(spaceId)).ok, true);
  for (const each of [manager, viewer]) {
    each.signIn();
    const events = await deletions();
    assert.deepEqual(events.map(({ actorId }) => actorId), [manager.id]);
  }
  for (const each of [expired, admin]) {
    each.signIn();
    assert.deepEqual(await deletions(), []);
  }
});

test("Trash requires current manager access, revokes links and rejects stale operations", async () => {
  const { changeTrash, loadVault, loadItemInfo, updateItem } = await import("../app/(vault)/actions.ts");
  const manager = await member();
  const viewer = await member();
  const editor = await member();
  const expired = await member();
  const { itemId, spaceId, left } = await makeSpace([
    [manager, { role: "manage" }], [viewer, { role: "view" }], [editor, { role: "edit" }],
    [expired, { role: "manage", expiresAt: new Date(1) }],
  ]);
  const lookup = async () => (await loadVault())?.items.find(row => row.id === itemId);
  manager.signIn();
  const original = (await lookup())!;
  const version = original.updatedAt;
  assert.equal((await changeTrash(itemId, version, "purge")).ok, false);
  for (const user of [viewer, editor, expired]) {
    user.signIn();
    assert.equal((await changeTrash(itemId, version, "trash")).ok, false);
  }
  manager.signIn();
  assert.ok((await changeTrash(itemId, version, "trash")).ok);
  assert.equal((await left())[4], 0);
  const removed = (await lookup())!;
  assert.ok(removed.trashedAt && removed.updatedAt > version);
  assert.equal(await loadItemInfo(itemId), null);
  assert.equal((await updateItem({
    id: itemId, keyVersion: 1, encryptedData: "v1." + key(12) + "." + key(32), updatedAt: removed.updatedAt,
  })).ok, false);
  assert.equal((await changeTrash(itemId, version, "restore")).ok, false);
  for (const user of [viewer, editor, expired]) {
    user.signIn();
    assert.equal(await lookup(), undefined);
    assert.equal((await changeTrash(itemId, removed.updatedAt, "restore")).ok, false);
    assert.equal((await changeTrash(itemId, removed.updatedAt, "purge")).ok, false);
  }
  manager.signIn();
  assert.ok((await changeTrash(itemId, removed.updatedAt, "restore")).ok);
  assert.equal((await left())[4], 0);
  viewer.signIn();
  const active = (await lookup())!;
  assert.equal(active.trashedAt, null);
  assert.equal(active.spaceId, spaceId);
  manager.signIn();
  assert.ok((await changeTrash(itemId, active.updatedAt, "trash")).ok);
  const latest = (await lookup())!;
  assert.equal((await changeTrash(itemId, removed.updatedAt, "purge")).ok, false);
  assert.ok((await changeTrash(itemId, latest.updatedAt, "purge")).ok);
  assert.equal(await lookup(), undefined);
  assert.equal((await changeTrash(itemId, latest.updatedAt, "restore")).ok, false);
});

test("demotion, revocation and a missing session prevent restoring from Trash", async () => {
  const { changeTrash, loadVault } = await import("../app/(vault)/actions.ts");
  const manager = await member();
  const { itemId, spaceId } = await makeSpace([[manager, { role: "manage" }]]);
  const version = async () => (await loadVault())!.items.find(row => row.id === itemId)!.updatedAt;
  assert.ok((await changeTrash(itemId, await version(), "trash")).ok);
  const when = await version();
  await db.update(spaceMembers).set({ role: "edit" }).where(eq(spaceMembers.spaceId, spaceId));
  assert.equal((await changeTrash(itemId, when, "restore")).ok, false);
  await db.delete(spaceMembers).where(eq(spaceMembers.spaceId, spaceId));
  assert.equal((await changeTrash(itemId, when, "restore")).ok, false);
  jar.clear();
  assert.equal((await changeTrash(itemId, when, "restore")).ok, false);
});

test("renaming requires a current manager, a sealed name and the current key version", async () => {
  const manager = await member();
  const editor = await member();
  const viewer = await member();
  const expired = await member();
  const { spaceId } = await makeSpace([
    [manager, { role: "manage" }], [editor, { role: "edit" }], [viewer, { role: "view" }],
    [expired, { role: "manage", expiresAt: new Date(0) }],
  ]);
  const sealed = "v1." + key(12) + "." + key();
  for (const denied of [editor, viewer, expired]) {
    denied.signIn();
    assert.equal((await renameSpace(spaceId, 1, sealed)).ok, false);
  }
  manager.signIn();
  assert.equal((await renameSpace(spaceId, 1, "invalid")).ok, false);
  assert.equal((await renameSpace(spaceId, 2, sealed)).ok, false);
  assert.equal((await renameSpace(spaceId, 1, sealed)).ok, true);
  const [saved] = await db.select().from(spaces).where(eq(spaces.id, spaceId));
  assert.equal(saved.encryptedName, sealed);
  jar.clear();
  assert.equal((await renameSpace(spaceId, 1, sealed)).ok, false);
});
