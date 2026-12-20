"use server";

import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { auditEvents, invites, users } from "@/db/schema";
import { confirmIdentity } from "@/lib/auth/confirm";
import { replaceCredentials, stillConfirmed } from "@/lib/auth/credentials";
import { hasPasswordKeys, passwordColumns, type PasswordKeys } from "@/lib/auth/password-keys";
import { allowAttempt } from "@/lib/auth/rate-limit";
import {
  hashSessionToken,
  newSessionToken,
  openTotpSecret,
  sealTotpSecret,
} from "@/lib/auth/secrets";
import { emailOwner } from "@/lib/auth/notify";
import { getSessionUser } from "@/lib/auth/session";
import { matchTotp, toBase32 } from "@/lib/auth/totp";
import {
  ATTEMPTS,
  createBackupCodes,
  fail,
  type Result,
  TOO_MANY,
  WRONG_CODE,
} from "@/lib/auth/two-step";
import { emailIsOn, emailSettings, sendInvite } from "@/lib/email";
import { cleanEmail } from "@/lib/input";

const SIGNED_OUT = "You’ve been signed out. Please sign in again.";
const PHONE_WINDOW = 10 * 60_000;
const INVITE_DAYS = 7;

export const renewBackupCodes = safely(
  async (authKey: string, code: string): Promise<Result<{ codes: string[] }>> => {
    const confirmed = await confirmIdentity(authKey, code);
    if (!("user" in confirmed)) return confirmed;
    const { user } = confirmed;
    const result = await getDb().transaction(async (tx): Promise<Result<{ codes: string[] }>> => {
      if (!(await stillConfirmed(tx, user))) return fail(SIGNED_OUT);
      const codes = await createBackupCodes(user.id, tx);
      await tx
        .insert(auditEvents)
        .values({ actorId: user.id, action: "backup_codes_renewed", source: "server" });
      return { ok: true, codes };
    });
    if (result.ok) emailOwner(user.id, "backup_codes_renewed");
    return result;
  },
);

/** The account key stays the same, so the recovery key and everything in the vault still open. */
export const changePassword = safely(
  async (authKey: string, code: string, next: PasswordKeys): Promise<Result> => {
    if (!next || !hasPasswordKeys(next)) return fail("Please check what you entered and try again.");
    const confirmed = await confirmIdentity(authKey, code);
    if (!("user" in confirmed)) return confirmed;
    const done = await replaceCredentials(confirmed.user, passwordColumns(next), {
      action: "password_changed",
    });
    return done ? { ok: true } : fail(SIGNED_OUT);
  },
);

/** The old phone keeps working until the new one has proved itself in `finishPhoneChange`. */
export const startPhoneChange = safely(
  async (authKey: string, code: string): Promise<Result<{ secret: string; email: string }>> => {
    const confirmed = await confirmIdentity(authKey, code);
    if (!("user" in confirmed)) return confirmed;
    const { user } = confirmed;
    const secret = randomBytes(20);
    const started = await getDb()
      .update(users)
      .set({
        pendingTotpSecret: sealTotpSecret(secret, user.id),
        pendingTotpExpiresAt: new Date(Date.now() + PHONE_WINDOW),
      })
      .where(and(eq(users.id, user.id), eq(users.credentialVersion, user.credentialVersion)))
      .returning({ id: users.id });
    if (!started.length) return fail(SIGNED_OUT);
    return { ok: true, secret: toBase32(secret), email: user.email };
  },
);

export const finishPhoneChange = safely(async (code: string): Promise<Result> => {
  const user = await getSessionUser("active");
  if (!user) return fail(SIGNED_OUT);
  if (!user.pendingTotpSecret) return fail("That took too long. Please start again.");
  if (!(await allowAttempt("confirm-totp", user.id, ATTEMPTS))) return fail(TOO_MANY);
  const secret = openTotpSecret(user.pendingTotpSecret, user.id);
  const step = typeof code === "string" ? matchTotp(secret, code) : null;
  if (step === null) return fail(WRONG_CODE);

  // The old phone may be in someone else’s hands, so this signs out everywhere but here.
  const done = await replaceCredentials(
    user,
    { totpSecret: user.pendingTotpSecret, totpLastStep: step },
    { action: "phone_changed" },
    and(
      eq(users.pendingTotpSecret, user.pendingTotpSecret),
      gt(users.pendingTotpExpiresAt, new Date()),
    ),
  );
  return done ? { ok: true } : fail("That took too long. Please start again.");
});

/**
 * Admins only. The database keeps the token's hash. With email on, the link goes only to the person
 * invited, so using it shows they can read that inbox. Otherwise the token is returned, once.
 */
export const createInvite = safely(
  async (
    emailInput: string,
    authKey: string,
    code: string,
  ): Promise<Result<{ token: string | null; email: string }>> => {
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    if (!user.isAdmin) return fail("Only an admin can invite people.");
    const email = cleanEmail(emailInput);
    // Mail services read "x<person@example.com>" as a name and another address.
    if (!email || /[<>()[\]\\,;:"]/.test(email)) {
      return fail("Please enter a valid email address.");
    }

    const db = getDb();
    const [existing] = await db
      .select({ confirmed: users.totpConfirmedAt, removed: users.removedAt })
      .from(users)
      .where(eq(users.email, email));
    if (existing?.removed) {
      return fail("That person was removed. You can let them back in on the Security page.");
    }
    if (existing?.confirmed) return fail("That person already has an account.");
    const byEmail = emailIsOn();
    const settings = emailSettings();
    if (byEmail && !settings) {
      return fail("Email isn’t set up properly. Check EMAIL_FROM and APP_URL on the server.");
    }
    // Last, so a mistake above does not use up a code.
    const confirmed = await confirmIdentity(authKey, code);
    if (!("user" in confirmed)) return confirmed;

    const token = newSessionToken();
    const invite = {
      tokenHash: hashSessionToken(token),
      invitedBy: user.id,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60_000),
    };
    // A new link replaces any earlier one for the same email, and any sign-up started with it:
    // someone else may have opened that link first.
    const saved = await db.transaction(async (tx) => {
      if (!(await stillConfirmed(tx, confirmed.user))) return false;
      await tx
        .insert(invites)
        .values({ email, ...invite })
        .onConflictDoUpdate({ target: invites.email, set: invite });
      await tx.delete(users).where(and(eq(users.email, email), isNull(users.totpConfirmedAt)));
      await tx
        .insert(auditEvents)
        .values({ actorId: user.id, action: "person_invited", source: "server" });
      return true;
    });
    if (!saved) return fail(SIGNED_OUT);
    if (!byEmail || !settings) return { ok: true, token, email };

    if (!(await sendInvite(settings, { to: email, token, days: INVITE_DAYS }))) {
      // Nobody knows where this link ended up, so it must not work.
      await db.delete(invites).where(eq(invites.tokenHash, invite.tokenHash));
      return fail("We couldn’t send the email. Try again with a new code from your phone.");
    }
    return { ok: true, token: null, email };
  },
);
