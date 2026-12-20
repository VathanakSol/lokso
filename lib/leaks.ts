// Looks up passwords in Have I Been Pwned, straight from the browser. Only the first 5 of 40
// characters of each password's SHA-1 hash are sent, and thousands of passwords share those. Never
// send these through our server: it could tie them to a person.
import type { Item } from "./crypto/vault.ts";

export const LEAK_SERVICE = "https://api.pwnedpasswords.com";
const AT_ONCE = 5;
const TIMEOUT = 15_000;

type Checked = Pick<Item, "type" | "secret">;

/** API keys are random and belong to one service, so lists of leaked passwords don't have them. */
export const canCheckLeak = (item: Checked) => item.type !== "api-key" && item.secret !== "";

async function sha1(text: string) {
  const hash = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/** How often each leaked password was seen, by password. Throws if any of them went unchecked. */
export async function findLeaks(items: Checked[], signal: AbortSignal, get = fetch) {
  const groups = new Map<string, { secret: string; rest: string }[]>();
  for (const secret of new Set(items.filter(canCheckLeak).map((item) => item.secret))) {
    const hash = await sha1(secret);
    const prefix = hash.slice(0, 5);
    groups.set(prefix, [...(groups.get(prefix) ?? []), { secret, rest: hash.slice(5) }]);
  }

  const leaks = new Map<string, number>();
  const waiting = [...groups];
  const failed = new AbortController();
  const stop = AbortSignal.any([signal, failed.signal]);
  async function work() {
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [prefix, secrets] = next;
      stop.throwIfAborted();
      const response = await get(`${LEAK_SERVICE}/range/${prefix}`, {
        // Fills every answer up with made-up rows, seen 0 times, so its size says nothing.
        headers: { "Add-Padding": "true" },
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT)]),
      });
      if (!response.ok) throw new Error("The leak check did not answer");
      const lines = (await response.text()).trim().split(/\r?\n/);
      // Anything else, such as a Wi-Fi sign-in page, must not look like "no leaks".
      if (!lines.every((line) => /^[0-9A-F]{35}:\d+$/i.test(line))) {
        throw new Error("The leak check sent something unexpected");
      }
      const counts = new Map(
        lines.map((line) => [line.slice(0, 35).toUpperCase(), Number(line.slice(36))]),
      );
      for (const { secret, rest } of secrets) {
        const count = counts.get(rest);
        if (count) leaks.set(secret, count);
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  } catch (error) {
    failed.abort();
    throw error;
  }
  return leaks;
}
