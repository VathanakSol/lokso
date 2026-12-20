import "server-only";
import { randomInt } from "node:crypto";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { phoneResets, users } from "@/db/schema";
import { hashResetCode } from "./secrets";
import type { User } from "./two-step";

// For someone who lost both their phone and their backup codes. It takes all of these:
// - their master password, which starts the sign-in this belongs to
// - the whole reset code, which only the browser that asked was shown
// - an admin who spoke to them and saw that the start of the code matches
// - a day of waiting, so the real owner can stop it. A working code from their phone, a backup code
//   or any change of password or phone ends the request.

const DAY = 24 * 60 * 60_000;
export const RESET_WAIT = DAY;
/** To get it approved, and again to use it. */
export const RESET_WINDOW = 7 * DAY;
export const CODE_START = 4;

// No I, L, O or U, so a code survives being read out and written down.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const newResetCode = () =>
  Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

const cleanCode = (input: unknown) => {
  if (typeof input !== "string" || input.length > 40) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replaceAll("O", "0");
  return /^[0-9A-Z]{12}$/.test(code) ? code : null;
};

/** The request this code belongs to, if it still counts. */
export async function findReset(user: User, input: unknown) {
  const code = cleanCode(input);
  if (!code) return null;
  const [row] = await getDb()
    .select()
    .from(phoneResets)
    .where(
      and(
        eq(phoneResets.userId, user.id),
        eq(phoneResets.codeHash, hashResetCode(user.id, code)),
        eq(phoneResets.credentialVersion, user.credentialVersion),
        gt(phoneResets.expiresAt, new Date()),
      ),
    );
  return row ?? null;
}

/** For the write that connects the new phone: the same request is still there, approved and due. */
export const resetStillReady = (userId: string, codeHash: string) =>
  sql`exists (select 1 from ${phoneResets} where ${phoneResets.userId} = ${userId}
    and ${phoneResets.codeHash} = ${codeHash} and ${phoneResets.readyAt} <= ${Date.now()}
    and ${phoneResets.expiresAt} > ${Date.now()})`;

/** Requests an admin can still decide on. Not their own: that takes another admin. */
export const openResets = (adminId: string) =>
  getDb()
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      codeStart: phoneResets.codeStart,
      askedAt: phoneResets.createdAt,
      readyAt: phoneResets.readyAt,
    })
    .from(phoneResets)
    .innerJoin(
      users,
      and(
        eq(users.id, phoneResets.userId),
        eq(users.credentialVersion, phoneResets.credentialVersion),
        isNull(users.removedAt),
      ),
    )
    .where(and(gt(phoneResets.expiresAt, new Date()), ne(users.id, adminId)))
    .orderBy(phoneResets.createdAt);
