import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";
import { rateLimitKey } from "./secrets";

/** Counts this attempt and says whether it is allowed. One statement, so parallel calls all count. */
export async function allowAttempt(
  action: string,
  subject: string,
  { limit, minutes }: { limit: number; minutes: number },
) {
  const now = Date.now();
  const resetAt = now + minutes * 60_000;
  const expired = sql`${rateLimits.resetAt} <= ${now}`;
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key: rateLimitKey(action, subject), count: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${expired} then ${resetAt} else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ count: rateLimits.count });
  return row.count <= limit;
}
