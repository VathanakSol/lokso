import "server-only";
import { cookies } from "next/headers";
import { browserMark } from "./secrets";
import type { User } from "./two-step";

// Remembers that someone finished signing in with this browser before, so a first time can be
// emailed to them. It is only for that: it never skips a check, and does not show whose it is.
const secure = process.env.NODE_ENV === "production";
const COOKIE = secure ? "__Host-known" : "known";
const YEAR = 365 * 24 * 60 * 60;
/** People sharing one browser. */
const MOST = 5;

type Version = Pick<User, "id" | "credentialVersion">;
const markOf = (user: Version) => browserMark(user.id, user.credentialVersion);

const marks = async () =>
  ((await cookies()).get(COOKIE)?.value ?? "").split(".").filter((mark) => /^[\w-]{43}$/.test(mark));

export const isKnownBrowser = async (user: Version) => (await marks()).includes(markOf(user));

export async function rememberBrowser(user: Version) {
  const mine = markOf(user);
  const others = (await marks()).filter((mark) => mark !== mine);
  (await cookies()).set(COOKIE, [mine, ...others].slice(0, MOST).join("."), {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: YEAR,
  });
}
