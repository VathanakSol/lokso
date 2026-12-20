import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, jar, key, person, schema } from "./server-actions.ts";

const { accessRequests, spaces, spaceMembers, spaceKeys, items, shareLinks, sessions } = schema;
const { requestAccess, resolveRequest, loadInbox, loadMemberAccess, bulkAccess } =
  await import("../app/(vault)/shared/collaboration.ts");
const { addMember, deleteSpace, removeMember } = await import("../app/(vault)/shared/actions.ts");

async function member() {
  jar.clear();
  const { id } = await person();
  const cookies = new Map(jar);
  return { id, login() {
    jar.clear();
    for (const [name, value] of cookies) jar.set(name, value);
  } };
}
async function makeSpace(owner: string) {
  const id = randomUUID();
  await db.insert(spaces).values({ id, encryptedName: "sealed", createdBy: owner });
  await grant(id, owner, "manage");
  return id;
}
async function grant(spaceId: string, userId: string, role: "manage" | "view" | "edit", expiresAt?: Date) {
  await db.insert(spaceMembers).values({ spaceId, userId, role, expiresAt });
  await db.insert(spaceKeys).values({ spaceId, userId, keyVersion: 1, wrappedKey: "sealed" });
}
const access = (spaceId: string, userId: string) =>
  and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId));
const approve = (spaceId: string, userId: string, requestId: string, role: "edit" | "view" = "edit") =>
  addMember({ spaceId, userId, requestId, role, expiresAt: null, keyVersion: 1,
    wrappedKey: "v1." + key(12) + "." + key(32) });

test("requests are scoped, deduplicated and bound to requester, permission and current key", async () => {
  const owner = await member();
  const editor = await member();
  const requester = await member();
  const space = await makeSpace(owner.id);
  await grant(space, editor.id, "edit");
  assert.ok(await requestAccess(space, "manage" as never));
  assert.equal(await requestAccess(space, "edit"), null);
  assert.ok(await requestAccess(space, "view"));
  const mine = (await loadInbox())!.sent[0];
  assert.equal(mine.status, "pending");
  assert.equal(await db.$count(spaceMembers, access(space, requester.id)), 0);
  assert.equal(await db.$count(spaceKeys, eq(spaceKeys.userId, requester.id)), 0);
  editor.login();
  assert.ok(await requestAccess(space, "edit"));
  assert.deepEqual((await loadInbox())!.received, []);
  assert.ok(await resolveRequest(mine.id, "cancel"));
  assert.ok(await resolveRequest(mine.id, "decline"));
  assert.equal((await approve(space, requester.id, mine.id)).ok, false);
  owner.login();
  assert.equal((await loadInbox())!.received[0].userId, requester.id);
  assert.equal((await approve(space, requester.id, mine.id, "view")).ok, false);
  assert.equal((await approve(space, editor.id, mine.id)).ok, false);
  assert.ok((await approve(space, requester.id, mine.id)).ok);
  assert.equal((await approve(space, requester.id, mine.id)).ok, false);
  assert.equal((await loadInbox())!.received.length, 0);
  assert.equal(await db.$count(spaceKeys, eq(spaceKeys.userId, requester.id)), 1);
  requester.login();
  assert.equal((await loadInbox())!.sent[0].status, "approved");
  assert.ok(await resolveRequest(mine.id, "cancel"));
  assert.equal(await resolveRequest(mine.id, "dismiss"), null);
  assert.equal(await db.$count(spaceMembers, access(space, requester.id)), 1);
  assert.ok((await removeMember(space, requester.id)).ok);
  assert.equal(await requestAccess(space, "edit"), null);
  const second = (await loadInbox())!.sent[0];
  await db.update(spaces).set({ keyVersion: 2 }).where(eq(spaces.id, space));
  owner.login();
  assert.equal((await approve(space, requester.id, second.id)).ok, false);
  assert.equal(await resolveRequest(second.id, "decline"), null);
  requester.login();
  assert.equal((await loadInbox())!.sent[0].status, "declined");
  assert.equal(await resolveRequest(second.id, "dismiss"), null);
});

test("cancelled requests cannot be approved or substituted and deletion cleans up requests", async () => {
  const manager = await member();
  const guest = await member();
  const space = await makeSpace(manager.id);
  await requestAccess(space, "edit");
  const first = (await loadInbox())!.sent[0];
  assert.equal(await resolveRequest(first.id, "cancel"), null);
  await requestAccess(space, "edit");
  manager.login();
  assert.equal((await approve(space, guest.id, first.id)).ok, false);
  assert.ok((await deleteSpace(space)).ok);
  assert.equal(await db.$count(accessRequests, eq(accessRequests.spaceId, space)), 0);
});

test("bulk edits are all-or-nothing, protect the acting manager and revoke links and keys on removal", async () => {
  const owner = await member();
  const colleague = await member();
  const other = await member();
  const a = await makeSpace(owner.id);
  const b = await makeSpace(owner.id);
  const hidden = await makeSpace(other.id);
  await grant(a, colleague.id, "manage");
  await grant(b, colleague.id, "view");
  await grant(hidden, owner.id, "edit");
  const itemId = randomUUID();
  await db.insert(items).values({ id: itemId, spaceId: a, keyVersion: 1, encryptedData: "sealed" });
  await db.insert(shareLinks).values({ id: randomUUID(), itemId, createdBy: colleague.id,
    ciphertext: "sealed", maxOpens: 1, expiresAt: new Date(Date.now() + 60000) });
  owner.login();
  const rows = (await loadMemberAccess())!;
  assert.equal(rows.length, 4);
  assert.ok(!rows.some(row => row.spaceId === hidden));
  const selection = rows.filter(row => row.userId === colleague.id);
  assert.equal(selection.length, 2);
  assert.ok(await bulkAccess(rows, "remove"));
  assert.ok(await bulkAccess([...selection, selection[0]], "edit"));
  assert.ok(await bulkAccess([selection[0], { ...selection[1], since: 1 }], "edit"));
  assert.equal(await db.$count(shareLinks, eq(shareLinks.itemId, itemId)), 1);
  other.login();
  assert.ok(await bulkAccess(selection, "edit"));
  owner.login();
  assert.equal(await bulkAccess(selection, "edit"), null);
  assert.equal(await db.$count(shareLinks, eq(shareLinks.itemId, itemId)), 0);
  assert.ok(await bulkAccess(selection, "remove"));
  const latest = (await loadMemberAccess())!.filter(row => row.userId === colleague.id);
  assert.ok(latest.every(row => row.role === "edit"));
  assert.equal(await bulkAccess(latest, "remove"), null);
  assert.equal(await db.$count(spaceKeys, eq(spaceKeys.userId, colleague.id)), 0);
  for (const id of [a, b]) {
    assert.equal(await db.$count(spaceMembers, access(id, colleague.id)), 0);
    assert.equal(await db.$count(spaces, and(eq(spaces.id, id), eq(spaces.needsNewKey, true))), 1);
  }
});

test("temporary grants, demotion, expiry, revoked membership and expired sessions are enforced", async () => {
  const owner = await member();
  const guest = await member();
  const id = await makeSpace(owner.id);
  await grant(id, guest.id, "view", new Date(Date.now() + 60000));
  owner.login();
  const rows = (await loadMemberAccess())!.filter(row => row.userId === guest.id);
  assert.ok(await bulkAccess(rows, "manage"));
  await db.update(spaces).set({ keyVersion: 2 }).where(eq(spaces.id, id));
  assert.ok(await bulkAccess(rows, "remove"));
  const latest = (await loadMemberAccess())!.filter(row => row.userId === guest.id);
  await db.update(spaceMembers).set({ role: "edit" }).where(access(id, owner.id));
  assert.ok(await bulkAccess(latest, "remove"));
  await db.update(spaceMembers).set({ role: "manage", expiresAt: new Date(1) }).where(access(id, owner.id));
  assert.deepEqual(await loadMemberAccess(), []);
  assert.ok(await bulkAccess(latest, "remove"));
  await db.delete(spaceMembers).where(access(id, owner.id));
  assert.ok(await bulkAccess(latest, "remove"));
  await db.update(sessions).set({ expiresAt: new Date(1) }).where(eq(sessions.userId, owner.id));
  assert.equal(await loadInbox(), null);
  assert.equal(await loadMemberAccess(), null);
  assert.ok(await requestAccess(id, "view"));
  assert.ok(await bulkAccess(latest, "remove"));
});

test("a bulk selection changes exact member and space pairs without affecting other grants", async () => {
  const manager = await member();
  const one = await member();
  const two = await member();
  const a = await makeSpace(manager.id);
  const b = await makeSpace(manager.id);
  for (const space of [a, b]) {
    await grant(space, one.id, "view");
    await grant(space, two.id, "view");
  }
  manager.login();
  const rows = (await loadMemberAccess())!.filter(row =>
    (row.spaceId === a && row.userId === one.id) || (row.spaceId === b && row.userId === two.id));
  assert.equal(await bulkAccess(rows, "remove"), null);
  for (const [space, user] of [[a, two.id], [b, one.id]]) {
    assert.equal(await db.$count(spaceMembers, access(space, user)), 1);
    assert.equal(await db.$count(spaceKeys, and(eq(spaceKeys.spaceId, space), eq(spaceKeys.userId, user))), 1);
  }
});
