"use server";

import { and, count, desc, eq, inArray, isNull, max, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { auditEvents, contacts, items, sessions, shareLinks, spaceKeys, spaceMembers, spaces, users } from "@/db/schema";
import { activeSession } from "@/db/session-devices";
import { currentTokenHash, getSessionUser } from "@/lib/auth/session";
import { accessWindow, type Access } from "@/lib/vault-access";
import type { Role, SealedVault } from "@/lib/crypto/vault";
import { isId, isKey, isSealed } from "@/lib/input";
import { IMPORT_BATCH, MAX_BACKUP_ITEMS } from "@/lib/items";
import { findItem, findSpace, hasRoom, needsNewKey, notExpired } from "@/lib/spaces";

// Every export here is a public endpoint: each one checks the session and the role itself.

type Result = { ok: true } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const INVALID = "Please check what you entered and try again.";
const SIGNED_OUT = "You’ve been signed out. Please sign in again.";
const SPACE_CHANGED = "This space was just updated. Please reload and try again.";
const FULL = "This space is full. Please use another space, or shorten the notes.";
const NOT_ALLOWED = "You can’t add passwords to this space.";

const grantFields = {
  id: spaces.id,
  keyVersion: spaces.keyVersion,
  role: spaceMembers.role,
  expiresAt: spaceMembers.expiresAt,
};

export const checkAccess = safely(async (userId: string, active: boolean) => {
  const hash = await currentTokenHash();
  const db = getDb();
  const session = hash && await activeSession(db, hash);
  if (!hash || !session || session.userId !== userId) return null;
  if (active === true && (!session.seen || Date.now() - session.seen.getTime() >= 60_000)) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.tokenHash, hash));
  }
  const grants = await db.select(grantFields).from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(and(eq(spaceMembers.userId, userId), notExpired()));
  return accessWindow(grants, session.expiresAt);
});

/** The signed-in user's own spaces and items, still encrypted. */
export const loadVault = safely(async (): Promise<(SealedVault & { access: Access }) | null> => {
  const user = await getSessionUser("active");
  if (!user) return null;
  const db = getDb();
  const hash = await currentTokenHash();
  const session = hash && await activeSession(db, hash);
  if (!session || session.userId !== user.id) return null;
  const me = {
    userId: user.id,
    wrappedPrivateKey: user.wrappedPrivateKey,
    contacts: await db
      .select({ id: contacts.contactId, encryptedPublicKey: contacts.encryptedPublicKey })
      .from(contacts)
      .where(eq(contacts.userId, user.id)),
  };

  const mySpaces = await db
    .select({
      ...grantFields,
      encryptedName: spaces.encryptedName,
      needsNewKey: needsNewKey(),
    })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(and(eq(spaceMembers.userId, user.id), notExpired()));
  const access = accessWindow(mySpaces, session.expiresAt);
  if (!mySpaces.length) return { ...me, access, senders: [], spaces: [], keys: [], items: [] };

  const ids = mySpaces.map((space) => space.id);
  const [members, keys, senders, myItems, uses] = await Promise.all([
    db
      .select({ spaceId: spaceMembers.spaceId, total: count() })
      .from(spaceMembers)
      .where(and(inArray(spaceMembers.spaceId, ids), notExpired()))
      .groupBy(spaceMembers.spaceId),
    db
      .select({
        spaceId: spaceKeys.spaceId,
        keyVersion: spaceKeys.keyVersion,
        senderId: spaceKeys.senderId,
        wrappedKey: spaceKeys.wrappedKey,
      })
      .from(spaceKeys)
      .where(and(eq(spaceKeys.userId, user.id), inArray(spaceKeys.spaceId, ids))),
    db
      .selectDistinct({
        id: users.id,
        name: users.name,
        email: users.email,
        publicKey: users.publicKey,
      })
      .from(spaceKeys)
      .innerJoin(users, eq(users.id, spaceKeys.senderId))
      .where(and(eq(spaceKeys.userId, user.id), inArray(spaceKeys.spaceId, ids))),
    db
      .select({
        id: items.id,
        spaceId: items.spaceId,
        keyVersion: items.keyVersion,
        encryptedData: items.encryptedData,
        updatedAt: items.updatedAt,
        trashedAt: items.trashedAt,
      })
      .from(items)
      .where(and(
        inArray(items.spaceId, ids),
        or(isNull(items.trashedAt), inArray(items.spaceId,
          mySpaces.filter(space => space.role === "manage").map(space => space.id))),
      )),
    db
      .select({ itemId: auditEvents.itemId, at: max(auditEvents.createdAt) })
      .from(auditEvents)
      .where(and(eq(auditEvents.actorId, user.id), inArray(auditEvents.action, ["password_copied", "key_copied"])))
      .groupBy(auditEvents.itemId),
  ]);

  const memberCount = new Map(members.map((row) => [row.spaceId, row.total]));
  const lastUsed = new Map(uses.map((row) => [row.itemId, row.at?.getTime() ?? null]));
  return {
    ...me,
    access,
    senders,
    spaces: mySpaces.map((space) => ({ ...space, memberCount: memberCount.get(space.id) ?? 1 })),
    keys,
    items: myItems.map((item) => ({
      ...item,
      updatedAt: item.updatedAt.getTime(),
      trashedAt: item.trashedAt?.getTime() ?? null,
      lastUsedAt: lastUsed.get(item.id) ?? null,
    })),
  };
});

export const authorizeBackup = safely(async (
  spaceId: string, keyVersion: number, snapshot: { id: string; updatedAt: number }[],
): Promise<Result> => {
  if (!isId(spaceId) || !Number.isSafeInteger(keyVersion) || !Array.isArray(snapshot) ||
      !snapshot.length || snapshot.length > MAX_BACKUP_ITEMS ||
      !snapshot.every(row => isId(row?.id) && Number.isSafeInteger(row.updatedAt))) return fail(INVALID);
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  return getDb().transaction(async tx => {
    const space = await findSpace(tx, spaceId, user.id, ["manage"]);
    if (!space || space.keyVersion !== keyVersion) return fail(SPACE_CHANGED);
    const current = await tx.select({ id: items.id, updatedAt: items.updatedAt }).from(items)
      .where(and(eq(items.spaceId, spaceId), isNull(items.trashedAt)));
    const versions = new Map(snapshot.map(row => [row.id, row.updatedAt]));
    if (current.length !== snapshot.length ||
        current.some(row => versions.get(row.id) !== row.updatedAt.getTime())) return fail(SPACE_CHANGED);
    await tx.insert(auditEvents).values({
      actorId: user.id, spaceId, action: "backup_authorized", source: "server",
    });
    return { ok: true };
  });
});

export const createSpace = safely(
  async (input: {
    id: string;
    encryptedName: string;
    wrappedKey: string;
    restore?: { userId: string; items: { id: string; encryptedData: string }[] };
  }): Promise<Result> => {
    if (
      !isId(input?.id) ||
      !isSealed(input.encryptedName, 1000) ||
      !isSealed(input.wrappedKey, 200)
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);

    const spaceId = input.id;
    const restore = input.restore;
    if (restore !== undefined && (restore?.userId !== user.id || !Array.isArray(restore.items) ||
        !restore.items.length || restore.items.length > MAX_BACKUP_ITEMS ||
        !restore.items.every(row => isId(row?.id) && isSealed(row.encryptedData, 100_000)) ||
        new Set(restore.items.map(row => row.id)).size !== restore.items.length)) return fail(INVALID);
    return getDb().transaction(async (tx) => {
      if (restore && !(await hasRoom(tx, spaceId, restore.items.map(row => row.encryptedData.length)))) {
        return fail(FULL);
      }
      // The history of a deleted space stays. Whoever took over its id could read it.
      const [used] = await tx
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.spaceId, spaceId))
        .limit(1);
      if (used) return fail(INVALID);
      await tx
        .insert(spaces)
        .values({ id: spaceId, encryptedName: input.encryptedName, createdBy: user.id });
      await tx.insert(spaceMembers).values({ spaceId, userId: user.id, role: "manage" });
      await tx
        .insert(spaceKeys)
        .values({ spaceId, userId: user.id, keyVersion: 1, wrappedKey: input.wrappedKey });
      if (restore) {
        for (let start = 0; start < restore.items.length; start += IMPORT_BATCH) {
          await tx.insert(items).values(restore.items.slice(start, start + IMPORT_BATCH).map(row => ({
            id: row.id, spaceId, keyVersion: 1, encryptedData: row.encryptedData, createdBy: user.id,
          })));
        }
      }
      await tx.insert(auditEvents).values({
        actorId: user.id, spaceId, action: restore ? "backup_restored" : "space_created", source: "server",
      });
      return { ok: true };
    });
  },
);

export const createItem = safely(
  async (input: {
    id: string;
    spaceId: string;
    keyVersion: number;
    encryptedData: string;
  }): Promise<Result> => {
    if (
      !isId(input?.id) ||
      !isId(input.spaceId) ||
      !Number.isSafeInteger(input.keyVersion) ||
      !isSealed(input.encryptedData, 100_000)
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);

    const { id, spaceId, keyVersion, encryptedData } = input;
    // One transaction, so the space cannot get a new key between the check and the save.
    return getDb().transaction(async (tx) => {
      const space = await findSpace(tx, spaceId, user.id, ["edit", "manage"]);
      if (!space) return fail(NOT_ALLOWED);
      if (space.keyVersion !== keyVersion) return fail(SPACE_CHANGED);
      if (!(await hasRoom(tx, spaceId, [encryptedData.length]))) return fail(FULL);
      await tx
        .insert(items)
        .values({ id, spaceId, keyVersion, encryptedData, createdBy: user.id, updatedBy: user.id });
      await tx
        .insert(auditEvents)
        .values({
          actorId: user.id,
          spaceId,
          itemId: id,
          action: "item_created",
          source: "server",
        });
      return { ok: true };
    });
  },
);

/** Part of an import: all of these are saved, or none. One line in the activity log. */
export const createItems = safely(
  async (input: {
    spaceId: string;
    keyVersion: number;
    items: { id: string; encryptedData: string }[];
  }): Promise<Result> => {
    if (
      !isId(input?.spaceId) ||
      !Number.isSafeInteger(input.keyVersion) ||
      !Array.isArray(input.items) ||
      !input.items.length ||
      input.items.length > IMPORT_BATCH ||
      !input.items.every((item) => isId(item?.id) && isSealed(item.encryptedData, 100_000))
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);

    const { spaceId, keyVersion } = input;
    return getDb().transaction(async (tx) => {
      const space = await findSpace(tx, spaceId, user.id, ["edit", "manage"]);
      if (!space) return fail(NOT_ALLOWED);
      if (space.keyVersion !== keyVersion) return fail(SPACE_CHANGED);
      const sizes = input.items.map((item) => item.encryptedData.length);
      if (!(await hasRoom(tx, spaceId, sizes))) return fail(FULL);
      await tx.insert(items).values(
        input.items.map(({ id, encryptedData }) => ({
          id,
          spaceId,
          keyVersion,
          encryptedData,
          createdBy: user.id,
          updatedBy: user.id,
        })),
      );
      await tx
        .insert(auditEvents)
        .values({ actorId: user.id, spaceId, action: "items_imported", source: "server" });
      return { ok: true };
    });
  },
);

export const updateItem = safely(
  async (input: {
    id: string;
    keyVersion: number;
    encryptedData: string;
    updatedAt: number;
  }): Promise<Result> => {
    if (
      !isId(input?.id) ||
      !Number.isSafeInteger(input.keyVersion) ||
      !Number.isSafeInteger(input.updatedAt) ||
      !isSealed(input.encryptedData, 100_000)
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    const CHANGED = "Someone changed this while you were editing. Go back to see the new version.";
    return getDb().transaction(async (tx) => {
      const item = await findItem(input.id, user.id, ["edit", "manage"], tx);
      if (!item) return fail("You can’t change this password.");
      if (item.keyVersion !== input.keyVersion) return fail(CHANGED);
      if (!(await hasRoom(tx, item.spaceId, [input.encryptedData.length], input.id))) {
        return fail(FULL);
      }
      const updated = await tx
        .update(items)
        .set({
          encryptedData: input.encryptedData,
          keyVersion: input.keyVersion,
          updatedBy: user.id,
          // Always later than before, because it is also how stale edits are caught.
          updatedAt: new Date(Math.max(Date.now(), input.updatedAt + 1)),
        })
        .where(
          and(
            eq(items.id, input.id),
            eq(items.keyVersion, input.keyVersion),
            eq(items.updatedAt, new Date(input.updatedAt)),
          ),
        )
        .returning({ id: items.id });
      if (!updated.length) return fail(CHANGED);
      await tx.insert(auditEvents).values({
        actorId: user.id,
        spaceId: item.spaceId,
        itemId: input.id,
        action: "item_updated",
        source: "server",
      });
      return { ok: true };
    });
  },
);

/**
 * Puts an item in another space, encrypted there by the browser. Taking it out of a space is like
 * deleting it there, so that needs a manager. The id stays the same, so favorites keep working, but
 * its activity so far stays with the old space: people in the new one have no business seeing it.
 */
export const moveItem = safely(
  async (input: {
    id: string;
    updatedAt: number;
    spaceId: string;
    keyVersion: number;
    encryptedData: string;
  }): Promise<Result> => {
    if (
      !isId(input?.id) ||
      !isId(input.spaceId) ||
      !Number.isSafeInteger(input.updatedAt) ||
      !Number.isSafeInteger(input.keyVersion) ||
      !isSealed(input.encryptedData, 100_000)
    ) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    const { id, updatedAt, spaceId, keyVersion, encryptedData } = input;
    return getDb().transaction(async (tx) => {
      const item = await findItem(id, user.id, ["manage"], tx);
      if (!item) return fail("Only someone who manages this space can move its passwords.");
      if (item.spaceId === spaceId) return fail("It’s already in that space.");
      if (item.updatedAt.getTime() !== updatedAt) {
        return fail("Someone just changed this password. Please reload and try again.");
      }
      const target = await findSpace(tx, spaceId, user.id, ["edit", "manage"]);
      if (!target) return fail(NOT_ALLOWED);
      if (target.keyVersion !== keyVersion) return fail(SPACE_CHANGED);
      if (!(await hasRoom(tx, spaceId, [encryptedData.length]))) return fail(FULL);
      // Managers of the old space made these.
      await tx.delete(shareLinks).where(eq(shareLinks.itemId, id));
      await tx
        .update(items)
        .set({
          spaceId,
          keyVersion,
          encryptedData,
          updatedBy: user.id,
          updatedAt: new Date(Math.max(Date.now(), updatedAt + 1)),
        })
        .where(eq(items.id, id));
      const event = { actorId: user.id, itemId: id, source: "server" as const };
      await tx.insert(auditEvents).values([
        { ...event, spaceId: item.spaceId, action: "item_moved_out" },
        { ...event, spaceId, action: "item_moved_in" },
      ]);
      return { ok: true };
    });
  },
);

export const changeTrash = safely(async (
  itemId: string,
  updatedAt: number,
  operation: "trash" | "restore" | "purge",
): Promise<Result> => {
  if (!isId(itemId) || !Number.isSafeInteger(updatedAt) ||
      !["trash", "restore", "purge"].includes(operation)) return fail(INVALID);
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  return getDb().transaction(async (tx) => {
    const state = operation === "trash" ? "active" : "trash";
    const item = await findItem(itemId, user.id, ["manage"], tx, state);
    if (!item || item.updatedAt.getTime() !== updatedAt) return fail(SPACE_CHANGED);
    if (operation === "purge") {
      await tx.delete(items).where(eq(items.id, itemId));
    } else {
      const now = new Date(Math.max(Date.now(), updatedAt + 1));
      if (operation === "trash") {
        await tx.delete(shareLinks).where(eq(shareLinks.itemId, itemId));
      }
      await tx.update(items).set({
        trashedAt: operation === "trash" ? now : null,
        updatedAt: now,
        updatedBy: user.id,
      }).where(eq(items.id, itemId));
    }
    await tx.insert(auditEvents).values({
      actorId: user.id,
      spaceId: item.spaceId,
      itemId,
      action: operation === "trash" ? "item_trashed" : operation === "restore" ? "item_restored" : "item_deleted",
      source: "server",
    });
    return { ok: true };
  });
});

export type ItemInfo = {
  people: { id: string; name: string; role: Role }[];
  activity: {
    id: string;
    actorId: string | null;
    name: string | null;
    action: string;
    at: number;
  }[];
  /** There are older events than these. */
  hasMore: boolean;
};

/**
 * Accounts made before sharing hold an RSA key. Only such a key can be replaced, because teammates
 * check a safety code made from the current one.
 */
export const replaceOldKeyPair = safely(
  async (input: { publicKey: string; wrappedPrivateKey: string }): Promise<Result> => {
    if (!isKey(input?.publicKey, 65) || !isSealed(input.wrappedPrivateKey, 4000)) {
      return fail(INVALID);
    }
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    await getDb()
      .update(users)
      .set({ publicKey: input.publicKey, wrappedPrivateKey: input.wrappedPrivateKey })
      .where(and(eq(users.id, user.id), sql`length(${users.publicKey}) > 100`));
    return { ok: true };
  },
);

const LATEST_EVENTS = 8;
const FULL_HISTORY = 500;

/** Who can see an item, and what happened to it: lately, or as far back as we show. */
export const loadItemInfo = safely(async (itemId: string, full = false): Promise<ItemInfo | null> => {
  if (!isId(itemId)) return null;
  const user = await getSessionUser("active");
  const item = user && (await findItem(itemId, user.id, ["view", "edit", "manage"]));
  if (!item) return null;
  const db = getDb();
  const limit = full === true ? FULL_HISTORY : LATEST_EVENTS;
  const [people, activity] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, role: spaceMembers.role })
      .from(spaceMembers)
      .innerJoin(users, eq(users.id, spaceMembers.userId))
      .where(and(eq(spaceMembers.spaceId, item.spaceId), notExpired()))
      .orderBy(users.name),
    db
      .select({
        id: auditEvents.id,
        actorId: auditEvents.actorId,
        name: users.name,
        action: auditEvents.action,
        at: auditEvents.createdAt,
      })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorId))
      .where(and(eq(auditEvents.itemId, itemId), eq(auditEvents.spaceId, item.spaceId)))
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit + 1),
  ]);
  return {
    people,
    activity: activity.slice(0, limit).map((event) => ({ ...event, at: event.at.getTime() })),
    hasMore: activity.length > limit,
  };
});

const USES = ["password_copied", "password_viewed", "code_copied", "key_copied", "key_viewed"] as const;

/** Reported by the browser, for the activity log and "Recently used". */
export const recordUse = safely(
  async (itemId: string, action: (typeof USES)[number]): Promise<void> => {
    if (!isId(itemId) || !USES.includes(action)) return;
    const user = await getSessionUser("active");
    if (!user) return;
    const item = await findItem(itemId, user.id, ["view", "edit", "manage"]);
    if (!item) return;
    await getDb()
      .insert(auditEvents)
      .values({ actorId: user.id, spaceId: item.spaceId, itemId, action, source: "client" });
  },
);
