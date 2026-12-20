import "server-only";
import { randomInt } from "node:crypto";
import { and, count, eq, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { auditEvents, backupCodes, phoneResets, users } from "@/db/schema";
import { FAILED_ACTIONS } from "@/lib/activity";
import { emailAboutFailures, emailOwner } from "./notify";
import { allowAttempt } from "./rate-limit";
import { hashBackupCode, openTotpSecret } from "./secrets";
import { matchTotp } from "./totp";

export type User = typeof users.$inferSelect;
export type Failure = { ok: false; error: string };
export type Result<T = object> = ({ ok: true } & T) | Failure;

export const fail = (error: string): Failure => ({ ok: false, error });

export const TOO_MANY = "Too many attempts. Please wait 15 minutes and try again.";
export const WRONG_CODE = "That code didn’t work. Wait for a new one and try again.";
export const ATTEMPTS = { limit: 10, minutes: 15 };

export async function record(actorId: string, action: string) {
  await getDb().insert(auditEvents).values({ actorId, action, source: "server" });
  if (FAILED_ACTIONS.includes(action)) emailAboutFailures(actorId, action);
}

/** Whoever has a working code has not lost everything, so a request to replace the phone is off. */
async function endPhoneReset(userId: string) {
  const ended = await getDb()
    .delete(phoneResets)
    .where(eq(phoneResets.userId, userId))
    .returning({ userId: phoneResets.userId });
  if (ended.length) await record(userId, "phone_reset_stopped");
}

const BACKUP_CODES = 8;
// No I, L, O or U, so codes survive being written down and read back.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Replaces all of a user's backup codes. They are shown once; only hashes are kept. */
export async function createBackupCodes(
  userId: string,
  tx: Pick<ReturnType<typeof getDb>, "delete" | "insert">,
): Promise<string[]> {
  const codes = Array.from({ length: BACKUP_CODES }, () =>
    Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""),
  );
  await tx.delete(backupCodes).where(eq(backupCodes.userId, userId));
  await tx
    .insert(backupCodes)
    .values(codes.map((code) => ({ userId, codeHash: hashBackupCode(userId, code) })));
  return codes.map((code) => `${code.slice(0, 5)}-${code.slice(5)}`);
}

export async function countBackupCodes(userId: string) {
  const [row] = await getDb()
    .select({ total: count() })
    .from(backupCodes)
    .where(eq(backupCodes.userId, userId));
  return row.total;
}

async function spendBackupCode(user: User, input: string) {
  const code = input.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replaceAll("O", "0");
  if (!/^[0-9A-Z]{10}$/.test(code)) return false;
  // Deleting is the check, so one code cannot be used twice at the same moment.
  const used = await getDb()
    .delete(backupCodes)
    .where(
      and(eq(backupCodes.userId, user.id), eq(backupCodes.codeHash, hashBackupCode(user.id, code))),
    )
    .returning({ userId: backupCodes.userId });
  return used.length > 0;
}

async function spendTotpCode(user: User, code: string) {
  if (!user.totpSecret) return false;
  const step = matchTotp(openTotpSecret(user.totpSecret, user.id), code);
  if (step === null) return false;
  // Each code works once, and only while this is still the connected phone. Checking both here
  // makes two simultaneous uses impossible.
  const used = await getDb()
    .update(users)
    .set({ totpLastStep: step })
    .where(
      and(
        eq(users.id, user.id),
        eq(users.totpSecret, user.totpSecret),
        lt(users.totpLastStep, step),
      ),
    )
    .returning({ id: users.id });
  return used.length > 0;
}

/**
 * Accepts a code from the phone, or a backup code in its place. Either works once. Someone who only
 * knows the password can use up the "totp" limit by signing in, so people who are already signed in
 * have their own, "confirm-totp", and so does recovery. Otherwise an attacker could stop the owner
 * changing that password.
 */
export async function checkCode(
  user: User,
  input: unknown,
  limit: "totp" | "confirm-totp" | "recovery-totp" = "totp",
): Promise<Result<{ usedBackupCode: boolean }>> {
  if (!(await allowAttempt(limit, user.id, ATTEMPTS))) return fail(TOO_MANY);
  if (typeof input === "string" && input.length <= 40) {
    if (await spendTotpCode(user, input)) {
      await endPhoneReset(user.id);
      return { ok: true, usedBackupCode: false };
    }
    if (await spendBackupCode(user, input)) {
      await endPhoneReset(user.id);
      await record(user.id, "backup_code_used");
      emailOwner(user.id, "backup_code_used");
      return { ok: true, usedBackupCode: true };
    }
  }
  await record(user.id, "two_step_failed");
  return fail(WRONG_CODE);
}
