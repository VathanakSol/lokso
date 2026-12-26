"use server";

import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import {
  accessRequests,
  auditEvents,
  contacts,
  items,
  shareLinks,
  spaceKeys,
  spaceMembers,
  spaces,
  users,
} from "@/db/schema";
import { getSessionUser } from "@/lib/auth/session";
import type { Role } from "@/lib/crypto/vault";
import { isId, isSealed } from "@/lib/input";
import { findItem, findSpace, linksMadeBy, notExpired, type Reader } from "@/lib/spaces";

// Every export here is a public endpoint: each one checks the session and the role itself.

type Result = { ok: true } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const INVALID = "Please check what you entered and try again.";
const SIGNED_OUT = "You’ve been signed out. Please sign in again.";
const NOT_MANAGER = "Only people who can manage this space can do that.";
const CHANGED = "This space was just updated. Please try again.";
const LAST_MANAGER = "Someone has to manage this space. Let another person manage it first.";

const ROLES: Role[] = ["view", "edit", "manage"];
const ANY_ROLE = ROLES;
const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);

const HOUR = 60 * 60_000;
const LINK_HOURS = [1, 24, 7 * 24];
const LINK_OPENS = [1, 5];

export type TeamMember = { id: string; name: string; email: string; publicKey: string };
export type Sharing = {
  members: (TeamMember & { isOwner: boolean; role: Role; expiresAt: number | null; expired: boolean })[];
  /** Everyone with an account. Managers only, for adding people. */
  team: TeamMember[];
  /** Managers only. */
  links: {
    id: string;
    itemId: string;
    createdBy: string;
    opened: number;
    maxOpens: number;
    expiresAt: number;
  }[];
};

const person = {
  id: users.id,
  name: users.name,
  email: users.email,
  publicKey: users.publicKey,
};

/** True if nobody but this user could manage the space. Managers never have an end date. */
async function isOnlyManager(db: Reader, spaceId: string, userId: string) {
  const managers = await db
    .select({ id: spaceMembers.userId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.role, "manage")));
  return managers.every((manager) => manager.id === userId);
}

export const loadSharing = safely(async (spaceId: string): Promise<Sharing | null> => {
  if (!isId(spaceId)) return null;
  const user = await getSessionUser("active");
  const db = getDb();
  const space = user && (await findSpace(db, spaceId, user.id, ANY_ROLE));
  if (!space) return null;
  const now = Date.now();

  const members = await db
    .select({ ...person, role: spaceMembers.role, expiresAt: spaceMembers.expiresAt })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(eq(spaceMembers.spaceId, spaceId))
    .orderBy(spaceMembers.createdAt);
  const result = {
    members: members.map((member) => ({
      ...member,
      isOwner: member.id === space.createdBy && member.role === "manage",
      expiresAt: member.expiresAt?.getTime() ?? null,
      expired: member.expiresAt !== null && member.expiresAt.getTime() <= now,
    })),
    team: [],
    links: [],
  };
  if (space.role !== "manage") return result;

  const [team, links] = await Promise.all([
    db
      .select(person)
      .from(users)
      .where(
        and(isNotNull(users.totpConfirmedAt), isNull(users.removedAt), ne(users.id, user.id)),
      )
      .orderBy(users.name),
    db
      .select({
        id: shareLinks.id,
        itemId: shareLinks.itemId,
        createdBy: users.name,
        opened: shareLinks.openCount,
        maxOpens: shareLinks.maxOpens,
        expiresAt: shareLinks.expiresAt,
      })
      .from(shareLinks)
      .innerJoin(items, eq(items.id, shareLinks.itemId))
      .innerJoin(users, eq(users.id, shareLinks.createdBy))
      .where(and(eq(items.spaceId, spaceId), gt(shareLinks.expiresAt, new Date(now))))
      .orderBy(desc(shareLinks.createdAt)),
  ]);
  return {
    ...result,
    team,
    links: links.map((link) => ({ ...link, expiresAt: link.expiresAt.getTime() })),
  };
});

/** Remembers that this user checked someone's safety code. */
export const saveContact = safely(
  async (contactId: string, encryptedPublicKey: string): Promise<Result> => {
    if (!isId(contactId) || !isSealed(encryptedPublicKey, 2000)) return fail(INVALID);
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    const db = getDb();
    const [contact] = await db.select({ id: users.id }).from(users).where(eq(users.id, contactId));
    if (!contact || contactId === user.id) return fail(INVALID);
    await db
      .insert(contacts)
      .values({ userId: user.id, contactId, encryptedPublicKey })
      .onConflictDoUpdate({
        target: [contacts.userId, contacts.contactId],
        set: { encryptedPublicKey },
      });
    return { ok: true };
  },
);

export const addMember = safely(
  async (input: {
    spaceId: string;
    userId: string;
    role: Role;
    expiresAt: number | null;
    keyVersion: number;
    wrappedKey: string;
    requestId?: string;
  }): Promise<Result> => {
    if (
      !isId(input?.spaceId) ||
      !isId(input.userId) ||
      (input.requestId !== undefined && !isId(input.requestId)) ||
      !isRole(input.role) ||
      !(input.expiresAt === null || Number.isSafeInteger(input.expiresAt)) ||
      !Number.isSafeInteger(input.keyVersion) ||
      !isSealed(input.wrappedKey, 200)
    ) {
      return fail(INVALID);
    }
    const { spaceId, userId, role, keyVersion, wrappedKey } = input;
    if (input.expiresAt !== null && input.expiresAt <= Date.now()) {
      return fail("Please choose an end date in the future.");
    }
    if (input.expiresAt !== null && role === "manage") {
      return fail("Someone who can manage a space can’t have an end date.");
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);

    return getDb().transaction(async (tx) => {
      const space = await findSpace(tx, spaceId, user.id, ["manage"]);
      if (!space) return fail(NOT_MANAGER);
      if (space.keyVersion !== keyVersion) return fail(CHANGED);
      const [newMember] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(eq(users.id, userId), isNotNull(users.totpConfirmedAt), isNull(users.removedAt)),
        );
      if (!newMember) return fail("That person doesn’t have an account yet.");
      const [already] = await tx
        .select({ id: spaceMembers.userId })
        .from(spaceMembers)
        .where(
          and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId), notExpired()),
        );
      if (already) return fail("That person can already see this space.");

      const request = and(eq(accessRequests.spaceId, spaceId), eq(accessRequests.userId, userId));
      if (input.requestId) {
        const [pending] = await tx.select().from(accessRequests).where(request);
        if (pending?.id !== input.requestId || pending.status !== "pending" || pending.role !== role) {
          return fail("This request has changed. Refresh before approving.");
        }
      }
      await tx.update(accessRequests).set({ status: "approved" })
        .where(and(request, eq(accessRequests.status, "pending")));
      const member = {
        role,
        expiresAt: input.expiresAt === null ? null : new Date(input.expiresAt),
        createdAt: new Date(),
      };
      // The update is for someone whose access had ended.
      await tx
        .insert(spaceMembers)
        .values({ spaceId, userId, ...member })
        .onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: member });
      const key = { senderId: user.id, wrappedKey };
      await tx
        .insert(spaceKeys)
        .values({ spaceId, userId, keyVersion, ...key })
        .onConflictDoUpdate({
          target: [spaceKeys.spaceId, spaceKeys.userId, spaceKeys.keyVersion],
          set: key,
        });
      await tx.insert(auditEvents).values({
        actorId: user.id,
        spaceId,
        subjectId: userId,
        action: "member_added",
        source: "server",
      });
      return { ok: true };
    });
  },
);

export const changeRole = safely(
  async (spaceId: string, userId: string, role: Role): Promise<Result> => {
    if (!isId(spaceId) || !isId(userId) || !isRole(role)) return fail(INVALID);
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    return getDb().transaction(async (tx) => {
      if (!(await findSpace(tx, spaceId, user.id, ["manage"]))) return fail(NOT_MANAGER);
      const member = and(
        eq(spaceMembers.spaceId, spaceId),
        eq(spaceMembers.userId, userId),
        notExpired(),
      );
      const [current] = await tx
        .select({ expiresAt: spaceMembers.expiresAt })
        .from(spaceMembers)
        .where(member);
      if (!current) return fail(CHANGED);
      if (role === "manage" && current.expiresAt) {
        return fail("Their access has an end date. Remove them and add them again to change this.");
      }
      if (role !== "manage" && (await isOnlyManager(tx, spaceId, userId))) {
        return fail(LAST_MANAGER);
      }
      await tx.update(spaceMembers).set({ role }).where(member);
      if (role !== "manage") await tx.delete(shareLinks).where(linksMadeBy(tx, spaceId, userId));
      await tx.insert(auditEvents).values({
        actorId: user.id,
        spaceId,
        subjectId: userId,
        action: "role_changed",
        source: "server",
      });
      return { ok: true };
    });
  },
);

/**
 * Access ends here, at once. The person may have kept the space key, so a manager's browser has to
 * replace it afterwards with `replaceSpaceKey`. Anyone can remove themselves.
 */
export const removeMember = safely(async (spaceId: string, userId: string): Promise<Result> => {
  if (!isId(spaceId) || !isId(userId)) return fail(INVALID);
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  return getDb().transaction(async (tx) => {
    const roles: Role[] = userId === user.id ? ANY_ROLE : ["manage"];
    if (!(await findSpace(tx, spaceId, user.id, roles))) return fail(NOT_MANAGER);
    if (await isOnlyManager(tx, spaceId, userId)) return fail(LAST_MANAGER);
    const removed = await tx
      .delete(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
      .returning({ id: spaceMembers.userId });
    if (!removed.length) return fail(CHANGED);
    await tx.delete(accessRequests).where(and(eq(accessRequests.spaceId, spaceId), eq(accessRequests.userId, userId)));
    await tx
      .delete(spaceKeys)
      .where(and(eq(spaceKeys.spaceId, spaceId), eq(spaceKeys.userId, userId)));
    await tx.delete(shareLinks).where(linksMadeBy(tx, spaceId, userId));
    await tx.update(spaces).set({ needsNewKey: true }).where(eq(spaces.id, spaceId));
    await tx.insert(auditEvents).values({
      actorId: user.id,
      spaceId,
      subjectId: userId,
      action: userId === user.id ? "member_left" : "member_removed",
      source: "server",
    });
    return { ok: true };
  });
});

export const renameSpace = safely(async (spaceId: string, keyVersion: number, encryptedName: string): Promise<Result> => {
  if (!isId(spaceId) || !Number.isSafeInteger(keyVersion) || !isSealed(encryptedName, 1000)) return fail(INVALID);
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  return getDb().transaction(async tx => {
    const space = await findSpace(tx, spaceId, user.id, ["manage"]);
    if (!space) return fail(NOT_MANAGER);
    if (space.keyVersion !== keyVersion) return fail(CHANGED);
    const updated = await tx.update(spaces).set({ encryptedName })
      .where(and(eq(spaces.id, spaceId), eq(spaces.keyVersion, keyVersion)))
      .returning({ id: spaces.id });
    return updated.length ? { ok: true } : fail(CHANGED);
  });
});

/** Deletes a space and everything in it, for everyone. */
export const deleteSpace = safely(async (spaceId: string): Promise<Result> => {
  if (!isId(spaceId)) return fail(INVALID);
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  return getDb().transaction(async (tx) => {
    if (!(await findSpace(tx, spaceId, user.id, ["manage"]))) return fail(NOT_MANAGER);
    const members = await tx
      .select({ id: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), notExpired()));
    // Spelled out, so nothing is left behind where the database does not enforce foreign keys.
    await tx
      .delete(shareLinks)
      .where(
        inArray(
          shareLinks.itemId,
          tx.select({ id: items.id }).from(items).where(eq(items.spaceId, spaceId)),
        ),
      );
    await tx.delete(accessRequests).where(eq(accessRequests.spaceId, spaceId));
    await tx.delete(items).where(eq(items.spaceId, spaceId));
    await tx.delete(spaceKeys).where(eq(spaceKeys.spaceId, spaceId));
    await tx.delete(spaceMembers).where(eq(spaceMembers.spaceId, spaceId));
    await tx.delete(spaces).where(eq(spaces.id, spaceId));
    // One for each person, because nobody is a member any more. `loadActivity` shows them theirs.
    await tx.insert(auditEvents).values(
      members.map((member) => ({
        actorId: user.id,
        spaceId,
        subjectId: member.id,
        action: "space_deleted",
        source: "server" as const,
      })),
    );
    return { ok: true };
  });
});

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && new Set(a).size === a.length && b.every((each) => a.includes(each));

/** Swaps in a whole space that a manager's browser encrypted again with a new key. */
export const replaceSpaceKey = safely(
  async (input: {
    spaceId: string;
    keyVersion: number;
    encryptedName: string;
    keys: { userId: string; wrappedKey: string }[];
    items: { id: string; encryptedData: string; updatedAt: number }[];
  }): Promise<Result> => {
    if (
      !isId(input?.spaceId) ||
      !Number.isSafeInteger(input.keyVersion) ||
      !isSealed(input.encryptedName, 1000) ||
      !Array.isArray(input.keys) ||
      !Array.isArray(input.items) ||
      !input.keys.every((key) => isId(key?.userId) && isSealed(key.wrappedKey, 200)) ||
      !input.items.every(
        (item) =>
          isId(item?.id) &&
          isSealed(item.encryptedData, 100_000) &&
          Number.isSafeInteger(item.updatedAt),
      )
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    const { spaceId, keyVersion } = input;

    return getDb().transaction(async (tx) => {
      const space = await findSpace(tx, spaceId, user.id, ["manage"]);
      if (!space) return fail(NOT_MANAGER);
      if (space.keyVersion !== keyVersion - 1) return fail(CHANGED);

      // It has to cover exactly the current people and the newest version of every password.
      // Otherwise someone would lose access, or an edit made meanwhile would be lost.
      const members = await tx
        .select({ id: spaceMembers.userId })
        .from(spaceMembers)
        .where(and(eq(spaceMembers.spaceId, spaceId), notExpired()));
      const current = await tx
        .select({ id: items.id, updatedAt: items.updatedAt })
        .from(items)
        .where(eq(items.spaceId, spaceId));
      const version = (item: { id: string; updatedAt: number }) => `${item.id}:${item.updatedAt}`;
      if (
        !sameSet(
          input.keys.map((key) => key.userId),
          members.map((member) => member.id),
        ) ||
        !sameSet(
          input.items.map(version),
          current.map((item) => version({ id: item.id, updatedAt: item.updatedAt.getTime() })),
        )
      ) {
        return fail(CHANGED);
      }

      await tx
        .update(spaces)
        .set({ keyVersion, encryptedName: input.encryptedName, needsNewKey: false })
        .where(eq(spaces.id, spaceId));
      await tx.delete(spaceKeys).where(eq(spaceKeys.spaceId, spaceId));
      await tx.insert(spaceKeys).values(
        input.keys.map(({ userId, wrappedKey }) => ({
          spaceId,
          userId,
          keyVersion,
          senderId: userId === user.id ? null : user.id,
          wrappedKey,
        })),
      );
      if (input.items.length) {
        // One statement: a round trip per password could outlast the transaction.
        const data = JSON.stringify(
          Object.fromEntries(input.items.map((item) => [item.id, item.encryptedData])),
        );
        await tx
          .update(items)
          .set({
            keyVersion,
            encryptedData: sql`(select value from json_each(${data}) where key = ${items.id})`,
          })
          .where(eq(items.spaceId, spaceId));
      }
      await tx
        .insert(auditEvents)
        .values({ actorId: user.id, spaceId, action: "space_key_replaced", source: "server" });
      return { ok: true };
    });
  },
);

// --- Private links, for people without an account ---

export const createShareLink = safely(
  async (input: {
    id: string;
    itemId: string;
    ciphertext: string;
    hours: number;
    maxOpens: number;
  }): Promise<Result> => {
    if (
      !isId(input?.id) ||
      !isId(input.itemId) ||
      !isSealed(input.ciphertext, 100_000) ||
      !LINK_HOURS.includes(input.hours) ||
      !LINK_OPENS.includes(input.maxOpens)
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    const { id, itemId, ciphertext, maxOpens } = input;
    const now = Date.now();
    return getDb().transaction(async (tx) => {
      const item = await findItem(itemId, user.id, ["manage"], tx);
      if (!item) return fail(NOT_MANAGER);
      await tx.delete(shareLinks).where(lte(shareLinks.expiresAt, new Date(now)));
      await tx.insert(shareLinks).values({
        id,
        itemId,
        ciphertext,
        maxOpens,
        createdBy: user.id,
        expiresAt: new Date(now + input.hours * HOUR),
      });
      await tx.insert(auditEvents).values({
        actorId: user.id,
        spaceId: item.spaceId,
        itemId,
        action: "link_created",
        source: "server",
      });
      return { ok: true };
    });
  },
);

export const cancelShareLink = safely(async (id: string): Promise<Result> => {
  if (!isId(id)) return fail(INVALID);
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  const db = getDb();
  const [link] = await db
    .select({ itemId: shareLinks.itemId })
    .from(shareLinks)
    .where(eq(shareLinks.id, id));
  if (!link) return { ok: true }; // Already used up or ended.
  const item = await findItem(link.itemId, user.id, ["manage"]);
  if (!item) return fail(NOT_MANAGER);
  await db.batch([
    db.delete(shareLinks).where(eq(shareLinks.id, id)),
    db.insert(auditEvents).values({
      actorId: user.id,
      spaceId: item.spaceId,
      itemId: link.itemId,
      action: "link_cancelled",
      source: "server",
    }),
  ]);
  return { ok: true };
});
