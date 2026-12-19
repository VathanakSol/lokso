import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type { getDb } from "./index.ts";
import { auditEvents, sessions, users } from "./schema.ts";
import { isId } from "../lib/input.ts";

type Database = ReturnType<typeof getDb>;

export async function activeSession(db: Pick<Database, "select">, hash: string) {
  const [row] = await db
    .select({
      userId: sessions.userId,
      version: sessions.credentialVersion,
      expiresAt: sessions.expiresAt,
      seen: sessions.lastSeenAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(
      eq(sessions.tokenHash, hash),
      eq(sessions.stage, "active"),
      eq(sessions.credentialVersion, users.credentialVersion),
      gt(sessions.expiresAt, new Date()),
      isNull(users.removedAt),
    ));
  return row;
}

export async function listDevices(db: Database, hash: string) {
  const current = await activeSession(db, hash);
  if (!current) return null;
  const rows = await db
    .select({
      id: sessions.publicId,
      device: sessions.device,
      current: eq(sessions.tokenHash, hash),
      created: sessions.createdAt,
      seen: sessions.lastSeenAt,
    })
    .from(sessions)
    .where(and(
      eq(sessions.userId, current.userId),
      eq(sessions.credentialVersion, current.version),
      eq(sessions.stage, "active"),
      gt(sessions.expiresAt, new Date()),
    ))
    .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt));
  return rows.map((row) => ({
    id: row.id,
    device: row.device || "Unknown browser",
    current: Boolean(row.current),
    created: row.created.getTime(),
    seen: row.seen?.getTime() ?? null,
  })).sort((a, b) => Number(b.current) - Number(a.current));
}

export async function revokeDevices(db: Database, hash: string, target: string) {
  if (target !== "others" && !isId(target)) return false;
  return db.transaction(async (tx) => {
    const current = await activeSession(tx, hash);
    if (!current) return false;
    const ended = await tx.delete(sessions).where(and(
      eq(sessions.userId, current.userId),
      ne(sessions.tokenHash, hash),
      eq(sessions.stage, "active"),
      eq(sessions.credentialVersion, current.version),
      gt(sessions.expiresAt, new Date()),
      target === "others" ? undefined : eq(sessions.publicId, target),
    )).returning({ id: sessions.publicId });
    if (!ended.length) return false;
    await tx.insert(auditEvents).values({
      actorId: current.userId,
      action: "session_revoked",
      source: "server",
    });
    return true;
  });
}
