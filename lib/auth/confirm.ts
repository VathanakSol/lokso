import "server-only";
import { isKey } from "@/lib/input";
import { allowAttempt } from "./rate-limit";
import { authKeyMatches } from "./secrets";
import { getSessionUser } from "./session";
import { ATTEMPTS, checkCode, fail, type Failure, record, TOO_MANY, type User } from "./two-step";

/**
 * A session alone is not enough to change how someone signs in, or who is on the team: ask for
 * both factors again.
 */
export async function confirmIdentity(
  authKey: unknown,
  code: unknown,
): Promise<Failure | { user: User }> {
  const user = await getSessionUser("active");
  if (!user) return fail("You’ve been signed out. Please sign in again.");
  if (!(await allowAttempt("confirm", user.id, ATTEMPTS))) return fail(TOO_MANY);
  if (!isKey(authKey, 32) || !authKeyMatches(authKey, user.authHash)) {
    await record(user.id, "confirm_failed");
    return fail("That master password isn’t right.");
  }
  const checked = await checkCode(user, code, "confirm-totp");
  return checked.ok ? { user } : checked;
}
