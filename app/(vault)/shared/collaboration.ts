"use server";

import { and, desc, eq, inArray, isNull, max, or } from "drizzle-orm";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { accessRequests as requests, auditEvents, shareLinks, spaceKeys, spaceMembers as members, spaces, users } from "@/db/schema";
import { openResets } from "@/lib/auth/phone-reset";
import { allowAttempt } from "@/lib/auth/rate-limit";
import { getSessionUser } from "@/lib/auth/session";
import type { Role } from "@/lib/crypto/vault";
import { isId } from "@/lib/input";
import { findSpace, findSpaces, linksMadeBy, notExpired, stillOnTeam, type Reader } from "@/lib/spaces";

const changed = "Access has changed. Refresh and try again.";
const signedOut = "Please sign in again.";
const managed = (db: Reader, userId: string) => db.select({ id: members.spaceId })
  .from(members).innerJoin(users, stillOnTeam())
  .where(and(eq(members.userId, userId), eq(members.role, "manage"), notExpired()));

export const requestAccess = safely(async (spaceId: string, role: "view" | "edit") => {
  if (!isId(spaceId) || (role !== "view" && role !== "edit")) return "Check the space link and permission.";
  const user = await getSessionUser("active");
  if (!user) return signedOut;
  if (!await allowAttempt("request-access", user.id, { limit: 20, minutes: 60 })) {
    return "Too many requests. Please try again later.";
  }
  return getDb().transaction(async tx => {
    if (await findSpace(tx, spaceId, user.id, ["view", "edit", "manage"])) {
      return "You already have access. Refresh your vault.";
    }
    const [target] = await tx.select({ id: spaces.id }).from(spaces).where(eq(spaces.id, spaceId));
    if (!target) return "This space link is unavailable.";
    const [saved] = await tx.insert(requests).values({ id: crypto.randomUUID(), spaceId, userId: user.id, role })
      .onConflictDoNothing().returning({ id: requests.id });
    if (!saved) return "Check your existing request in Notifications first.";
    return null;
  });
});

const requestFields = {
  id: requests.id, spaceId: requests.spaceId, role: requests.role,
  status: requests.status, createdAt: requests.createdAt,
};

export const loadInbox = safely(async () => {
  const user = await getSessionUser("active");
  if (!user) return null;
  const db = getDb();
  const received = await db.select({
    ...requestFields, userId: users.id, name: users.name, email: users.email,
  }).from(requests).innerJoin(users, eq(users.id, requests.userId))
    .where(and(inArray(requests.spaceId, managed(db, user.id)), eq(requests.status, "pending"), isNull(users.removedAt)))
    .orderBy(desc(requests.createdAt));
  const sent = await db.select(requestFields).from(requests)
    .where(eq(requests.userId, user.id)).orderBy(desc(requests.createdAt));
  // When each space this person manages was last backed up, by anyone.
  const managing = await db.select({ spaceId: spaces.id, createdAt: spaces.createdAt }).from(spaces)
    .where(inArray(spaces.id, managed(db, user.id)));
  const saved = new Map((await db.select({ spaceId: auditEvents.spaceId, at: max(auditEvents.createdAt) })
    .from(auditEvents)
    .where(and(eq(auditEvents.action, "backup_authorized"), inArray(auditEvents.spaceId, managed(db, user.id))))
    .groupBy(auditEvents.spaceId)).map(row => [row.spaceId, row.at?.getTime() ?? null]));
  const backups = managing.map(space => ({
    spaceId: space.spaceId, createdAt: space.createdAt.getTime(), last: saved.get(space.spaceId) ?? null,
  }));
  const phoneResets = user.isAdmin ? (await openResets(user.id)).filter(row => !row.readyAt).length : 0;
  return { received, sent, backups, phoneResets };
});

export type Inbox = NonNullable<Awaited<ReturnType<typeof loadInbox>>>;
export type Incoming = Inbox["received"][number];

export const resolveRequest = safely(async (id: string, operation: "decline" | "cancel" | "dismiss") => {
  if (!isId(id) || !["decline", "cancel", "dismiss"].includes(operation)) return changed;
  const user = await getSessionUser("active");
  if (!user) return signedOut;
  return getDb().transaction(async tx => {
    const [row] = await tx.select().from(requests).where(eq(requests.id, id));
    if (!row) return changed;
    if (operation === "decline") {
      if (row.status !== "pending" || !await findSpace(tx, row.spaceId, user.id, ["manage"])) return changed;
      await tx.update(requests).set({ status: "declined" }).where(eq(requests.id, id));
    } else {
      if (row.userId !== user.id || (operation === "cancel") !== (row.status === "pending")) return changed;
      await tx.delete(requests).where(eq(requests.id, id));
    }
    return null;
  });
});

export const loadMemberAccess = safely(async () => {
  const user = await getSessionUser("active");
  if (!user) return null;
  const db = getDb();
  const rows = await db.select({
    spaceId: members.spaceId, userId: users.id, name: users.name, email: users.email,
    role: members.role, expiresAt: members.expiresAt, since: members.createdAt, keyVersion: spaces.keyVersion,
  }).from(members).innerJoin(users, stillOnTeam()).innerJoin(spaces, eq(spaces.id, members.spaceId))
    .where(inArray(members.spaceId, managed(db, user.id))).orderBy(users.name, users.id);
  return rows.map(row => ({
    ...row, expiresAt: row.expiresAt?.getTime() ?? null, since: row.since.getTime(),
    expired: !!row.expiresAt && row.expiresAt.getTime() <= Date.now(),
  }));
});

export type Membership = NonNullable<Awaited<ReturnType<typeof loadMemberAccess>>>[number];
type Selection = Omit<Membership, "name" | "email" | "expired">;
const roles: Role[] = ["view", "edit", "manage"];

export const bulkAccess = safely(async (selection: Selection[], action: Role | "remove") => {
  if (!Array.isArray(selection) || !selection.length || selection.length > 50 ||
      (action !== "remove" && !roles.includes(action)) ||
      !selection.every(row => isId(row?.spaceId) && isId(row.userId) && roles.includes(row.role) &&
        Number.isSafeInteger(row.keyVersion) && Number.isSafeInteger(row.since) &&
        (row.expiresAt === null || Number.isSafeInteger(row.expiresAt))) ||
      new Set(selection.map(row => row.spaceId + row.userId)).size !== selection.length) return changed;
  const user = await getSessionUser("active");
  if (!user) return signedOut;
  if (selection.some(row => row.userId === user.id)) return "Change your own access separately.";
  if (action === "manage" && selection.some(row => row.expiresAt !== null)) {
    return "Managers can’t have an end date. Remove temporary memberships from the selection.";
  }
  return getDb().transaction(async tx => {
    // Validate the entire selection before the first write. The acting manager always stays.
    const ids = [...new Set(selection.map(row => row.spaceId))];
    const allowed = await findSpaces(tx, ids, user.id, ["manage"]);
    const versions = new Map(allowed.map(space => [space.id, space.keyVersion]));
    if (selection.some(row => versions.get(row.spaceId) !== row.keyVersion)) return changed;

    // Match exact pairs, never the cross product of users and spaces.
    const member = (row: Selection) => and(eq(members.spaceId, row.spaceId), eq(members.userId, row.userId));
    const current = await tx.select({
      spaceId: members.spaceId, userId: members.userId, role: members.role,
      since: members.createdAt, expiresAt: members.expiresAt,
    }).from(members).innerJoin(users, stillOnTeam())
      .where(and(or(...selection.map(member)), notExpired()));
    if (current.length !== selection.length || !selection.every(row => current.some(entry =>
      entry.spaceId === row.spaceId && entry.userId === row.userId && entry.role === row.role &&
      entry.since.getTime() === row.since && (entry.expiresAt?.getTime() ?? null) === row.expiresAt
    ))) return changed;

    const changes = selection.filter(row => row.role !== action);
    if (!changes.length) return null;
    const targets = or(...changes.map(member));
    if (action === "remove") {
      await tx.delete(members).where(targets);
      await tx.delete(spaceKeys).where(or(...changes.map(row =>
        and(eq(spaceKeys.spaceId, row.spaceId), eq(spaceKeys.userId, row.userId)))));
      await tx.delete(requests).where(or(...changes.map(row =>
        and(eq(requests.spaceId, row.spaceId), eq(requests.userId, row.userId)))));
      await tx.update(spaces).set({ needsNewKey: true }).where(inArray(spaces.id, ids));
    } else {
      await tx.update(members).set({ role: action }).where(targets);
    }
    if (action !== "manage") {
      await tx.delete(shareLinks).where(or(...changes.map(row => linksMadeBy(tx, row.spaceId, row.userId))));
    }
    await tx.insert(auditEvents).values(changes.map(row => ({
      spaceId: row.spaceId, actorId: user.id, subjectId: row.userId,
      action: action === "remove" ? "member_removed" : "role_changed", source: "server" as const,
    })));
    return null;
  });
});
