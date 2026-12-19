import "server-only";
import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection, userAgent } from "next/server";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { auditEvents, rateLimits, sessions, users } from "@/db/schema";
import { hashSessionToken, newSessionToken } from "./secrets";

export type Stage = (typeof sessions.$inferSelect)["stage"];

const MINUTE = 60_000;
const ACTIVE_LIFETIME = 12 * 60 * MINUTE;
export const PENDING_LIFETIME = 10 * MINUTE;

const secure = process.env.NODE_ENV === "production";
const COOKIE = secure ? "__Host-session" : "session";

export async function currentTokenHash() {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? hashSessionToken(token) : null;
}

/** A new session to store, and its cookie. Set the cookie only once the row is saved. */
export async function prepareSession(
  user: { id: string; credentialVersion: number },
  stage: Stage,
) {
  const now = Date.now();
  const expiresAt = new Date(now + (stage === "active" ? ACTIVE_LIFETIME : PENDING_LIFETIME));
  const token = newSessionToken();
  // Keep only a coarse display label. Never persist the full User-Agent or IP address.
  const agent = userAgent({ headers: await headers() });
  const device = [agent.browser.name, agent.os.name].filter(Boolean).join(" on ").slice(0, 80);

  return {
    row: {
      publicId: crypto.randomUUID(),
      tokenHash: hashSessionToken(token),
      userId: user.id,
      credentialVersion: user.credentialVersion,
      stage,
      expiresAt,
      device: device || null,
      lastSeenAt: new Date(now),
    },
    setCookie: async () => {
      (await cookies()).set(COOKIE, token, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        expires: expiresAt,
      });
    },
  };
}

/**
 * Marks a sign-in or recovery that passed its first step. It is taken away when the same browser
 * finishes or starts again, so one that stays means someone had the password but not the phone.
 */
export const UNFINISHED = "sign_in_unfinished";

/**
 * Replaces this browser's session, so a token never carries over from one stage to the next. The
 * event is saved with it or not at all, and has the same id as the session.
 */
export async function startSession(
  user: { id: string; credentialVersion: number },
  stage: Stage,
  action?: string,
) {
  const db = getDb();
  const { row, setCookie } = await prepareSession(user, stage);
  const now = Date.now();
  const previous = await currentTokenHash();
  await db.delete(sessions).where(lte(sessions.expiresAt, new Date(now)));
  await db.delete(rateLimits).where(lte(rateLimits.resetAt, now));
  await db.transaction(async (tx) => {
    if (previous) {
      const [old] = await tx
        .delete(sessions)
        .where(eq(sessions.tokenHash, previous))
        .returning({ id: sessions.publicId, userId: sessions.userId });
      // Only for the same person: signing in as someone else must not hide the first try.
      if (old?.id && old.userId === user.id) {
        await tx
          .delete(auditEvents)
          .where(and(eq(auditEvents.id, old.id), eq(auditEvents.action, UNFINISHED)));
      }
    }
    await tx.insert(sessions).values(row);
    if (action) {
      await tx
        .insert(auditEvents)
        .values({ id: row.publicId, actorId: user.id, action, source: "server" });
    }
  });
  await setCookie();
}

/** The user behind this browser's session, only if the session is at exactly this stage. */
export async function getSessionUser(stage: Stage) {
  const tokenHash = await currentTokenHash();
  if (!tokenHash) return null;
  const [row] = await getDb()
    .select({ user: users })
    .from(sessions)
    .innerJoin(
      users,
      and(eq(users.id, sessions.userId), eq(users.credentialVersion, sessions.credentialVersion)),
    )
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        eq(sessions.stage, stage),
        gt(sessions.expiresAt, new Date()),
        isNull(users.removedAt),
      ),
    );
  return row?.user ?? null;
}

export async function endSession() {
  const tokenHash = await currentTokenHash();
  if (tokenHash) await getDb().delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  (await cookies()).set(COOKIE, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/** For pages: the signed-in user, or a redirect to sign in. */
export const requireUser = safely(async () => {
  // Expiry is checked against the clock, so this must run per request, never in a prerender.
  await connection();
  const user = await getSessionUser("active");
  if (!user) redirect("/sign-in");
  return { id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin };
});
