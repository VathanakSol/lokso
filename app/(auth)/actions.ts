"use server";

import { randomBytes } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { invites, sessions, users } from "@/db/schema";
import { replaceCredentials } from "@/lib/auth/credentials";
import { hasPasswordKeys, passwordColumns, type PasswordKeys } from "@/lib/auth/password-keys";
import { allowAttempt } from "@/lib/auth/rate-limit";
import {
  authKeyMatches,
  hashAuthKey,
  hashSessionToken,
  saltForUnknownEmail,
  sealTotpSecret,
} from "@/lib/auth/secrets";
import { endSession, getSessionUser, startSession, UNFINISHED } from "@/lib/auth/session";
import { toBase32 } from "@/lib/auth/totp";
import {
  ATTEMPTS,
  checkCode,
  countBackupCodes,
  createBackupCodes,
  fail,
  record,
  type Result,
  TOO_MANY,
  type User,
} from "@/lib/auth/two-step";
import { KDF } from "@/lib/crypto/keys";
import { cleanEmail, isId, isKey, isSealed, isText } from "@/lib/input";

// Every export here is a public endpoint. Arguments are untrusted, whatever their type says.

const INVALID = "Please check what you entered and try again.";
const SETUP_WINDOW = 24 * 60 * 60_000;
const REMOVED = "Your account was turned off. Ask your admin if you still need it.";
const TIMED_OUT = "That took too long. Please start again.";

type RecoveryKeys = { recoveryAuthKey: string; recoveryWrappedAccountKey: string };

const hasKeys = (input: PasswordKeys & RecoveryKeys) =>
  hasPasswordKeys(input) &&
  isKey(input.recoveryAuthKey, 32) &&
  isSealed(input.recoveryWrappedAccountKey, 200);

const keyColumns = (input: PasswordKeys & RecoveryKeys) => ({
  ...passwordColumns(input),
  recoveryAuthHash: hashAuthKey(input.recoveryAuthKey),
  recoveryWrappedAccountKey: input.recoveryWrappedAccountKey,
});

// --- Helpers ---

/** Saved after the answer is sent, so the time it takes does not show that the account exists. */
const recordLater = (userId: string, action: string) =>
  after(safely(async () => void (await record(userId, action))));

const kdfOf = (user: User) => ({
  salt: user.kdfSalt,
  params: {
    memory: user.kdfMemory,
    iterations: user.kdfIterations,
    parallelism: user.kdfParallelism,
  },
});

// --- Sign up: by invitation, except for the very first account ---

const someoneSignedUp = () =>
  sql<number>`exists (select 1 from ${users} where ${users.totpConfirmedAt} is not null)`;

/** Whether this visitor may sign up, and as whom. */
export const getSignUpAccess = safely(
  async (token: string | null): Promise<{ allowed: boolean; email: string | null }> => {
    if (isKey(token, 32)) {
      const [invite] = await getDb()
        .select({ email: invites.email })
        .from(invites)
        .where(
          and(eq(invites.tokenHash, hashSessionToken(token)), gt(invites.expiresAt, new Date())),
        );
      if (invite) return { allowed: true, email: invite.email };
    }
    const [first] = await getDb()
      .select({ id: users.id })
      .from(users)
      .where(isNotNull(users.totpConfirmedAt))
      .limit(1);
    return { allowed: !first, email: null };
  },
);

export const signUp = safely(
  async (
    input: PasswordKeys &
      RecoveryKeys & {
        userId: string;
        email: string;
        name: string;
        publicKey: string;
        wrappedPrivateKey: string;
        inviteToken: string | null;
      },
  ): Promise<Result> => {
    const email = cleanEmail(input?.email);
    if (
      !email ||
      !isText(input.name, 100) ||
      !input.name.trim() ||
      !isId(input.userId) ||
      !hasKeys(input) ||
      !isKey(input.publicKey, 65) ||
      !isSealed(input.wrappedPrivateKey, 4000)
    ) {
      return fail(INVALID);
    }
    if (!(await allowAttempt("sign-up", email, ATTEMPTS))) return fail(TOO_MANY);

    const db = getDb();
    // Taking the invite deletes it, so one link cannot make two accounts.
    const invited = isKey(input.inviteToken, 32)
      ? await db
          .delete(invites)
          .where(
            and(
              eq(invites.tokenHash, hashSessionToken(input.inviteToken)),
              eq(invites.email, email),
              gt(invites.expiresAt, new Date()),
            ),
          )
          .returning({ email: invites.email })
      : [];
    if (!invited.length) {
      const [first] = await db
        .select({ id: users.id })
        .from(users)
        .where(isNotNull(users.totpConfirmedAt))
        .limit(1);
      if (first) return fail("You need a working invite link to sign up. Ask your admin for one.");
    }
    // A sign-up that never finished its phone step holds no data, so it can be replaced.
    await db.delete(users).where(and(eq(users.email, email), isNull(users.totpConfirmedAt)));
    const created = await db
      .insert(users)
      .values({
        id: input.userId,
        email,
        name: input.name.trim(),
        isAdmin: !invited.length,
        ...keyColumns(input),
        publicKey: input.publicKey,
        wrappedPrivateKey: input.wrappedPrivateKey,
      })
      .onConflictDoNothing()
      .returning({ id: users.id, credentialVersion: users.credentialVersion });
    if (!created.length) return fail("This email already has an account. Try signing in.");

    await startSession(created[0], "totp_setup");
    return { ok: true };
  },
);

export const startTotpSetup = safely(
  async (): Promise<Result<{ secret: string; email: string }>> => {
    const user = await getSessionUser("totp_setup");
    if (!user) return fail(TIMED_OUT);
    const secret = randomBytes(20);
    const updated = await getDb()
      .update(users)
      .set({ totpSecret: sealTotpSecret(secret, user.id) })
      .where(and(eq(users.id, user.id), isNull(users.totpConfirmedAt)))
      .returning({ id: users.id });
    if (!updated.length) return fail(TIMED_OUT);
    return { ok: true, secret: toBase32(secret), email: user.email };
  },
);

export const confirmTotpSetup = safely(
  async (code: string): Promise<Result<{ codes: string[] }>> => {
    const user = await getSessionUser("totp_setup");
    if (!user || user.totpConfirmedAt || !user.totpSecret) return fail(TIMED_OUT);
    const checked = await checkCode(user, code);
    if (!checked.ok) return checked;
    // Only if the secret is still the one just checked: another tab may have replaced it.
    const confirmed = await getDb()
      .update(users)
      .set({ totpConfirmedAt: new Date() })
      .where(
        and(
          eq(users.id, user.id),
          isNull(users.totpConfirmedAt),
          eq(users.totpSecret, user.totpSecret),
          // Two people can start as "the first account", but only one can finish.
          user.isAdmin ? sql`not ${someoneSignedUp()}` : undefined,
        ),
      )
      .returning({ id: users.id });
    if (!confirmed.length) return fail(TIMED_OUT);
    await getDb().delete(sessions).where(eq(sessions.userId, user.id));
    await startSession(user, "active");
    await record(user.id, "account_created");
    return { ok: true, codes: await getDb().transaction((tx) => createBackupCodes(user.id, tx)) };
  },
);

// --- Sign in ---

export const getKdf = safely(async (emailInput: string) => {
  const email = cleanEmail(emailInput);
  if (!email) return { salt: saltForUnknownEmail(""), params: KDF };
  const [user] = await getDb().select().from(users).where(eq(users.email, email));
  return user ? kdfOf(user) : { salt: saltForUnknownEmail(email), params: KDF };
});

export const signIn = safely(
  async (emailInput: string, authKey: string): Promise<Result<{ next: "totp" | "totp_setup" }>> => {
    const email = cleanEmail(emailInput);
    if (!email || !isKey(authKey, 32)) return fail(INVALID);
    if (!(await allowAttempt("sign-in", email, ATTEMPTS))) return fail(TOO_MANY);

    const [user] = await getDb().select().from(users).where(eq(users.email, email));
    if (!user || !authKeyMatches(authKey, user.authHash)) {
      if (user) recordLater(user.id, "sign_in_failed");
      return fail("That email and password don’t match.");
    }
    if (user.removedAt) return fail(REMOVED);
    if (!user.totpConfirmedAt && user.createdAt.getTime() < Date.now() - SETUP_WINDOW) {
      return fail("Your sign-up wasn’t finished in time. Ask your admin for a new invite link.");
    }
    const next = user.totpConfirmedAt ? "totp" : "totp_setup";
    await startSession(user, next, next === "totp" ? UNFINISHED : undefined);
    return { ok: true, next };
  },
);

export const verifyTotp = safely(
  async (
    code: string,
  ): Promise<
    Result<{ userId: string; wrappedAccountKey: string; backupCodesLeft: number | null }>
  > => {
    const user = await getSessionUser("totp");
    if (!user) return fail(TIMED_OUT);
    const checked = await checkCode(user, code);
    if (!checked.ok) return checked;
    await startSession(user, "active", "signed_in");
    return {
      ok: true,
      userId: user.id,
      wrappedAccountKey: user.wrappedAccountKey,
      // Only when one was just used, so the browser can suggest connecting a new phone.
      backupCodesLeft: checked.usedBackupCode ? await countBackupCodes(user.id) : null,
    };
  },
);

/** What a signed-in browser needs to unlock again after a reload or time away. */
export const getUnlockData = safely(async () => {
  const user = await getSessionUser("active");
  return user && { userId: user.id, wrappedAccountKey: user.wrappedAccountKey, ...kdfOf(user) };
});

export const signOut = safely(async () => {
  await endSession();
});

// --- Recovery: needs the recovery key and a code from the phone or a backup code ---

export const startRecovery = safely(
  async (emailInput: string, recoveryAuthKey: string): Promise<Result> => {
    const email = cleanEmail(emailInput);
    if (!email || !isKey(recoveryAuthKey, 32)) return fail(INVALID);
    if (!(await allowAttempt("recovery", email, ATTEMPTS))) return fail(TOO_MANY);

    const [user] = await getDb()
      .select()
      .from(users)
      .where(and(eq(users.email, email), isNotNull(users.totpConfirmedAt)));
    if (!user || !authKeyMatches(recoveryAuthKey, user.recoveryAuthHash)) {
      if (user) recordLater(user.id, "recovery_failed");
      return fail("That email and recovery key don’t match.");
    }
    if (user.removedAt) return fail(REMOVED);
    await startSession(user, "recovery_totp", UNFINISHED);
    return { ok: true };
  },
);

export const verifyRecoveryTotp = safely(
  async (code: string): Promise<Result<{ userId: string; recoveryWrappedAccountKey: string }>> => {
    const user = await getSessionUser("recovery_totp");
    if (!user) return fail(TIMED_OUT);
    const checked = await checkCode(user, code, "recovery-totp");
    if (!checked.ok) return checked;
    await startSession(user, "recovery_reset", UNFINISHED);
    return {
      ok: true,
      userId: user.id,
      recoveryWrappedAccountKey: user.recoveryWrappedAccountKey,
    };
  },
);

export const completeRecovery = safely(
  async (input: PasswordKeys & RecoveryKeys): Promise<Result> => {
    if (!input || !hasKeys(input)) return fail(INVALID);
    const user = await getSessionUser("recovery_reset");
    if (!user) return fail(TIMED_OUT);

    const done = await replaceCredentials(user, keyColumns(input), { action: "account_recovered" });
    return done ? { ok: true } : fail(TIMED_OUT);
  },
);
