import "server-only";
import { and, count, eq, gt, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { auditEvents, users } from "@/db/schema";
import { type AlertEmail, emailIsOn, emailSettings, sendAlert } from "@/lib/email";
import { allowAttempt } from "./rate-limit";

const DAY = 24 * 60;
/** The same as in lib/alerts.ts: fewer is most likely the owner mistyping. */
const FEWEST_TRIES = 3;

/** After the answer is sent, so a slow or broken mail service never holds up or undoes anything. */
const later = (work: () => Promise<void>) =>
  after(async () => {
    try {
      await safely(work)();
    } catch {
      console.error("Security email failed (could not prepare it)");
    }
  });

async function deliver(to: string[], kind: AlertEmail) {
  const settings = emailSettings();
  if (!settings) return console.error("Security email not sent: check EMAIL_FROM and APP_URL");
  // A second try, because some kinds are not sent again that day.
  for (const each of to) {
    if (!(await sendAlert(settings, each, kind))) await sendAlert(settings, each, kind);
  }
}

async function toOwner(userId: string, kind: AlertEmail) {
  const [user] = await getDb()
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.removedAt)));
  if (user) await deliver([user.email], kind);
}

const underLimit = (userId: string, kind: AlertEmail, limit: number) =>
  allowAttempt(`email-${kind}`, userId, { limit, minutes: DAY });

/**
 * Tells someone about their own account. Nobody can turn this off in the app, because someone who
 * broke in would do that first. `mostPerDay` is for what can be caused again and again. Keep it above 1 where the owner causes it
 * too, so their own does not hide someone else’s.
 */
export function emailOwner(userId: string, kind: AlertEmail, { mostPerDay = 0 } = {}) {
  if (!emailIsOn()) return;
  later(async () => {
    if (!mostPerDay || (await underLimit(userId, kind, mostPerDay))) await toOwner(userId, kind);
  });
}

/** Failed tries to get in. A wrong code means the password or recovery key was right. */
export function emailAboutFailures(userId: string, action: string) {
  if (!emailIsOn()) return;
  later(async () => {
    const codes = action === "two_step_failed";
    const actions = codes ? [action] : ["sign_in_failed", "recovery_failed", "confirm_failed"];
    const [row] = await getDb()
      .select({ total: count() })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.actorId, userId),
          inArray(auditEvents.action, actions),
          gt(auditEvents.createdAt, new Date(Date.now() - DAY * 60_000)),
        ),
      );
    if (row.total < FEWEST_TRIES) return;
    const kind = codes ? "wrong_codes" : "wrong_passwords";
    if (await underLimit(userId, kind, 1)) await toOwner(userId, kind);
  });
}

export const otherAdmins = (userId: string) =>
  getDb()
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        eq(users.isAdmin, true),
        ne(users.id, userId),
        isNotNull(users.totpConfirmedAt),
        isNull(users.removedAt),
      ),
    );

export function emailAdmins(userId: string, kind: AlertEmail) {
  if (!emailIsOn()) return;
  later(async () => deliver((await otherAdmins(userId)).map((admin) => admin.email), kind));
}
