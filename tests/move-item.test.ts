import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { changedSince, isDone } from "../lib/versions.ts";
import type { ItemData } from "../lib/items.ts";
import { db, jar, key, person, schema, security } from "./server-actions.ts";

const { moveItem, loadItemInfo, updateItem } = await import("../app/(vault)/actions.ts");
const { auditEvents, items, shareLinks, spaceKeys, spaceMembers, spaces, users } = schema;
type Role = "view" | "edit" | "manage";

async function member(isAdmin = false) {
  jar.clear();
  const { id } = await person(isAdmin);
  const cookies = new Map(jar);
  return { id, signIn: () => { jar.clear(); for (const [name, value] of cookies) jar.set(name, value); } };
}
type Member = Awaited<ReturnType<typeof member>>;

async function makeSpace(people: [Member, Role, Date?][], keyVersion = 1) {
  const spaceId = randomUUID();
  await db.insert(spaces).values({ id: spaceId, encryptedName: "sealed", keyVersion });
  for (const [{ id: userId }, role, expiresAt] of people) {
    await db.insert(spaceMembers).values({ spaceId, userId, role, expiresAt });
    await db.insert(spaceKeys).values({ spaceId, userId, keyVersion, wrappedKey: "sealed" });
  }
  return spaceId;
}
async function makeItem(spaceId: string, createdBy: string) {
  const id = randomUUID();
  await db.insert(items).values({ id, spaceId, keyVersion: 1, encryptedData: "sealed", createdBy });
  return id;
}
const row = async (id: string) => (await db.select().from(items).where(eq(items.id, id)))[0];
const sealed = () => `v1.${key(12)}.${key(48)}`;
const move = async (id: string, spaceId: string, more: object = {}) =>
  moveItem({ id, spaceId, keyVersion: 1, encryptedData: sealed(),
    updatedAt: (await row(id)).updatedAt.getTime(), ...more });

test("a manager moves an item, its links stop and its history stays behind", async () => {
  const owner = await member();
  const from = await makeSpace([[owner, "manage"]]);
  const to = await makeSpace([[owner, "edit"]], 3);
  const id = await makeItem(from, owner.id);
  await db.insert(shareLinks).values({ id: randomUUID(), itemId: id, createdBy: owner.id,
    ciphertext: "sealed", maxOpens: 1, expiresAt: new Date(Date.now() + 60_000) });
  await db.insert(auditEvents).values({ actorId: owner.id, spaceId: from, itemId: id, action: "item_created", source: "server" });
  owner.signIn();
  const before = await row(id);
  assert.equal((await move(id, to)).ok, false, "old key of the new space");
  assert.equal((await move(id, from)).ok, false, "same space");
  assert.equal((await move(id, to, { keyVersion: 3, updatedAt: 1 })).ok, false, "stale copy");
  assert.deepEqual(await row(id), before);
  const encryptedData = sealed();
  assert.deepEqual(await move(id, to, { keyVersion: 3, encryptedData }), { ok: true });
  const after = await row(id);
  // A tab still open on the old space cannot write over it.
  assert.equal((await updateItem({ id, keyVersion: 3, encryptedData: sealed(), updatedAt: before.updatedAt.getTime() })).ok, false);
  assert.deepEqual([after.spaceId, after.keyVersion, after.encryptedData], [to, 3, encryptedData]);
  assert.ok(after.updatedAt > before.updatedAt);
  assert.equal(await db.$count(shareLinks, eq(shareLinks.itemId, id)), 0);
  assert.deepEqual((await loadItemInfo(id))?.activity.map((event) => event.action), ["item_moved_in"]);
  assert.equal(await db.$count(auditEvents, and(eq(auditEvents.spaceId, from), eq(auditEvents.action, "item_moved_out"))), 1);
});

test("moving needs manage where it is and edit where it goes", async () => {
  const past = new Date(Date.now() - 1000);
  const cases: [Role | null, Role | null, Date?, Date?][] = [
    ["edit", "manage"], ["view", "manage"], [null, "manage"], ["manage", "view"], ["manage", null],
    ["manage", "manage", past], ["manage", "manage", undefined, past],
  ];
  for (const [here, there, hereEnds, thereEnds] of cases) {
    const owner = await member();
    const mover = await member();
    const from = await makeSpace([[owner, "manage"], ...(here ? [[mover, here, hereEnds] as [Member, Role, Date?]] : [])]);
    const to = await makeSpace([[owner, "manage"], ...(there ? [[mover, there, thereEnds] as [Member, Role, Date?]] : [])]);
    const id = await makeItem(from, owner.id);
    mover.signIn();
    assert.equal((await move(id, to)).ok, false, `${here} to ${there}`);
    jar.clear();
    assert.equal((await move(id, to)).ok, false, "signed out");
    assert.equal((await row(id)).spaceId, from);
  }
});

test("an item cannot be moved into a full space or out of Trash", async () => {
  const owner = await member();
  const from = await makeSpace([[owner, "manage"]]);
  const to = await makeSpace([[owner, "manage"]]);
  const id = await makeItem(from, owner.id);
  const big = randomUUID();
  await db.insert(items).values({ id: big, spaceId: to, keyVersion: 1, encryptedData: "x".repeat(2_999_800) });
  owner.signIn();
  assert.match(JSON.stringify(await move(id, to)), /full/);
  await db.delete(items).where(eq(items.id, big));
  await db.update(items).set({ trashedAt: new Date() }).where(eq(items.id, id));
  assert.equal((await move(id, to)).ok, false);
  assert.equal((await row(id)).spaceId, from);
});

test("the list after someone left is for admins, and ticks are kept until they leave again", async () => {
  const admin = await member(true);
  const other = await member();
  const leaver = await member();
  const open = await makeSpace([[admin, "view"], [other, "manage"]]);
  const closed = await makeSpace([[other, "manage"]]);
  const mine = await makeItem(open, leaver.id);
  const hidden = await makeItem(closed, leaver.id);
  const theirs = async () => (await security.loadChangeLists())?.find((list) => list.id === leaver.id);
  admin.signIn();
  assert.equal(await theirs(), undefined);
  assert.equal((await security.checkChange(leaver.id, mine, true)).ok, false, "still on the team");
  const removedAt = new Date(Date.now() - 60_000);
  await db.update(users).set({ removedAt }).where(eq(users.id, leaver.id));
  let list = await theirs();
  assert.deepEqual([list?.used.map((each) => each.itemId), list?.usedElsewhere, list?.ticks], [[mine], 1, []]);
  assert.deepEqual(await security.checkChange(leaver.id, mine, true), { ok: true });
  assert.deepEqual((await theirs())?.ticks.map((tick) => [tick.itemId, tick.done]), [[mine, true]]);
  assert.deepEqual(await security.checkChange(leaver.id, mine, false), { ok: true });
  assert.deepEqual((await theirs())?.ticks.map((tick) => [tick.itemId, tick.done]), [[mine, false]]);
  assert.deepEqual(await security.checkChange(leaver.id, mine, true), { ok: true });
  assert.equal((await security.checkChange(leaver.id, hidden, true)).ok, false, "a space they cannot open");
  other.signIn();
  assert.equal(await security.loadChangeLists(), null);
  assert.equal((await security.checkChange(leaver.id, mine, false)).ok, false);
  admin.signIn();
  await db.update(users).set({ removedAt: new Date(Date.now() + 1000) }).where(eq(users.id, leaver.id));
  list = await theirs();
  assert.deepEqual(list?.ticks, []);
  assert.equal(list?.madeBackup, false);
  await db.insert(auditEvents).values({ actorId: leaver.id, spaceId: open, action: "backup_authorized", source: "server" });
  assert.equal((await theirs())?.madeBackup, true);
});

test("an item counts as changed only when its password and key both are", () => {
  const item: ItemData & { updatedAt: number } = { updatedAt: 30, type: "server", name: "Sample", address: "", username: "", notes: "", secret: "", secretChangedAt: 20 };
  const details = { sshKey: "sample" };
  assert.equal(changedSince({ ...item, secret: "a" }, 10), true);
  assert.equal(changedSince({ ...item, secret: "a" }, 20), false);
  assert.equal(changedSince({ ...item, details }, 10), false);
  assert.equal(changedSince({ ...item, details, keyChangedAt: 11 }, 10), true);
  assert.equal(changedSince({ ...item, secret: "a", details }, 10), false);
  assert.equal(changedSince({ ...item, secret: "a", secretChangedAt: 1, details, keyChangedAt: 11 }, 10), false);
  assert.equal(changedSince(item, 10), false);
});

test("an item is not ticked by itself when the person who left may still know it", () => {
  const item: ItemData & { updatedAt: number } = { updatedAt: 30, type: "login", name: "Sample", address: "",
    username: "", notes: "", secret: "a", secretChangedAt: 20 };
  assert.equal(changedSince({ ...item, versions: [{ secret: "b", changedAt: 15 }, { secret: "a", changedAt: 5 }] }, 10), false, "old one put back");
  assert.equal(changedSince({ ...item, versions: [{ secret: "b", changedAt: 5 }] }, 10), true);
  assert.equal(changedSince({ ...item, secretChangedAt: 1e12 }, 10), false, "date in the future");
  assert.equal(changedSince({ ...item, totpKey: "sample" }, 10), false);
  assert.equal(changedSince({ ...item, customFields: [{ label: "PIN", value: "1" }] }, 10), false);
  assert.equal(isDone(item, 10), true);
  assert.equal(isDone(item, 10, { done: false, at: 25 }), false, "unticked by hand");
  assert.equal(isDone(item, 10, { done: false, at: 15 }), true, "changed after that");
  assert.equal(isDone({ ...item, secretChangedAt: 1 }, 10, { done: true, at: 15 }), true);
});
