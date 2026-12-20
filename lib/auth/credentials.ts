import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { auditEvents, phoneResets, sessions, users } from "@/db/schema";
import type { AlertEmail } from "@/lib/email";
import { rememberBrowser } from "./known-browser";
import { emailOwner } from "./notify";
import { currentTokenHash, prepareSession, UNFINISHED } from "./session";
import type { User } from "./two-step";

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Version = Pick<User, "id" | "credentialVersion">;

const unchanged = (user: Version) =>
  and(
    eq(users.id, user.id),
    eq(users.credentialVersion, user.credentialVersion),
    isNull(users.removedAt),
  );

/**
 * Whether the password and phone are still the ones that were checked. Use it in the same
 * transaction as a write that needed `confirmIdentity`.
 */
export async function stillConfirmed(tx: Pick<Transaction, "select">, user: Version) {
  const [row] = await tx.select({ id: users.id }).from(users).where(unchanged(user));
  return Boolean(row);
}

/**
 * Changes how someone signs in. Every session ends, even one starting now, and this browser gets a
 * new one. All of it happens or none, so an error never leaves the change half done.
 */
export async function replaceCredentials(
  user: Version,
  change: Partial<typeof users.$inferInsert>,
  event: { action: AlertEmail },
  onlyIf?: SQL,
  /** More to write in the same transaction. */
  also?: (tx: Transaction) => Promise<void>,
) {
  const version = user.credentialVersion + 1;
  const session = await prepareSession({ id: user.id, credentialVersion: version }, "active");
  const hash = await currentTokenHash();
  const done = await getDb().transaction(async (tx) => {
    const changed = await tx
      .update(users)
      .set({
        // A phone change that someone else started must not outlive this.
        pendingTotpSecret: null,
        pendingTotpExpiresAt: null,
        ...change,
        credentialVersion: sql`${users.credentialVersion} + 1`,
      })
      .where(and(unchanged(user), onlyIf))
      .returning({ id: users.id });
    if (!changed.length) return false;
    const ended = await tx
      .delete(sessions)
      .where(eq(sessions.userId, user.id))
      .returning({ id: sessions.publicId, hash: sessions.tokenHash });
    // A recovery that got this far is finished.
    const mine = ended.find((session) => session.hash === hash)?.id;
    if (mine) {
      await tx
        .delete(auditEvents)
        .where(and(eq(auditEvents.id, mine), eq(auditEvents.action, UNFINISHED)));
    }
    await tx.delete(phoneResets).where(eq(phoneResets.userId, user.id));
    await also?.(tx);
    await tx.insert(sessions).values(session.row);
    await tx.insert(auditEvents).values({ actorId: user.id, ...event, source: "server" });
    return true;
  });
  if (done) {
    await session.setCookie();
    await rememberBrowser({ id: user.id, credentialVersion: version });
    emailOwner(user.id, event.action);
  }
  return done;
}
