import "server-only";
import { and, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { items, shareLinks, spaceKeys, spaceMembers, spaces, users } from "@/db/schema";
import type { Role } from "@/lib/crypto/vault";

/** The database, or a transaction on it. */
export type Reader = Pick<ReturnType<typeof getDb>, "select">;

export const notExpired = () =>
  or(isNull(spaceMembers.expiresAt), gt(spaceMembers.expiresAt, new Date()));

/** Also true once someone's access has ended by itself, while they may still hold the key. */
export const needsNewKey = () =>
  sql<boolean>`(${spaces.needsNewKey} or exists (
    select 1 from ${spaceKeys} k join ${spaceMembers} m on m.spaceId = k.spaceId and m.userId = k.userId
    where k.spaceId = ${spaces.id} and m.expiresAt <= ${Date.now()}
  ))`.mapWith(Boolean);

// Replacing a key sends the whole space at once, so keep it below bodySizeLimit in next.config.ts.
const MAX_SPACE_SIZE = 3_000_000;
/** Roughly what else is sent with each item. */
const ITEM_OVERHEAD = 150;

/** Whether items of these sizes fit. `replacing` is the item it takes the place of. */
export async function hasRoom(db: Reader, spaceId: string, sizes: number[], replacing = "") {
  const [{ total }] = await db
    .select({
      total: sql<number>`coalesce(sum(length(${items.encryptedData}) + ${ITEM_OVERHEAD}), 0)`,
    })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), sql`${items.id} <> ${replacing}`));
  return sizes.reduce((sum, size) => sum + size + ITEM_OVERHEAD, total) <= MAX_SPACE_SIZE;
}

/** For someone who can no longer manage the space. */
export const linksMadeBy = (db: Reader, spaceId: string, userId: string) =>
  and(
    eq(shareLinks.createdBy, userId),
    inArray(
      shareLinks.itemId,
      db.select({ id: items.id }).from(items).where(eq(items.spaceId, spaceId)),
    ),
  );

/** A request can start just before someone is removed, so role checks look at this too. */
export const stillOnTeam = () => and(eq(users.id, spaceMembers.userId), isNull(users.removedAt));

/** The space, if this user has one of these roles in it. */
export async function findSpace(db: Reader, spaceId: string, userId: string, roles: Role[]) {
  const [space] = await findSpaces(db, [spaceId], userId, roles);
  return space;
}

/** Batch equivalent with exactly the same permission and expiry checks. */
export function findSpaces(db: Reader, spaceIds: string[], userId: string, roles: Role[]) {
  return db
    .select({
      id: spaces.id,
      keyVersion: spaces.keyVersion,
      createdBy: spaces.createdBy,
      role: spaceMembers.role,
    })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .innerJoin(users, stillOnTeam())
    .where(
      and(
        inArray(spaceMembers.spaceId, spaceIds),
        eq(spaceMembers.userId, userId),
        inArray(spaceMembers.role, roles),
        notExpired(),
      ),
    );
}

/** The item's space, if this user has one of these roles in it. */
export async function findItem(
  itemId: string,
  userId: string,
  roles: Role[],
  db: Reader = getDb(),
  state: "active" | "trash" = "active",
) {
  const [item] = await db
    .select({ spaceId: items.spaceId, keyVersion: spaces.keyVersion, updatedAt: items.updatedAt })
    .from(items)
    .innerJoin(spaces, eq(spaces.id, items.spaceId))
    .innerJoin(spaceMembers, eq(spaceMembers.spaceId, items.spaceId))
    .innerJoin(users, stillOnTeam())
    .where(
      and(
        eq(items.id, itemId),
        state === "trash" ? isNotNull(items.trashedAt) : isNull(items.trashedAt),
        eq(spaceMembers.userId, userId),
        inArray(spaceMembers.role, roles),
        notExpired(),
      ),
    );
  return item;
}
