"use server";

import { and, eq, exists, gt, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import { auditEvents, items, shareLinks, spaceMembers, users } from "@/db/schema";
import { isId } from "@/lib/input";
import { notExpired, stillOnTeam } from "@/lib/spaces";

/**
 * No account needed: the link is the permission. Returns the encrypted password, which only the
 * rest of the link can open. Null if the link was used up, cancelled or has ended.
 */
export const openShareLink = safely(
  async (id: string): Promise<{ ciphertext: string; opensLeft: number } | null> => {
    if (!isId(id)) return null;
    return getDb().transaction(async (tx) => {
      // Counting and checking in one step, so two people cannot both use the last opening.
      const [link] = await tx
        .update(shareLinks)
        .set({ openCount: sql`${shareLinks.openCount} + 1` })
        .where(
          and(
            eq(shareLinks.id, id),
            lt(shareLinks.openCount, shareLinks.maxOpens),
            gt(shareLinks.expiresAt, new Date()),
            // A link stops working when its maker can no longer manage the space.
            exists(
              tx
                .select({ id: items.id })
                .from(items)
                .innerJoin(spaceMembers, eq(spaceMembers.spaceId, items.spaceId))
                .innerJoin(users, stillOnTeam())
                .where(
                  and(
                    eq(items.id, shareLinks.itemId),
                    eq(spaceMembers.userId, shareLinks.createdBy),
                    eq(spaceMembers.role, "manage"),
                    notExpired(),
                  ),
                ),
            ),
          ),
        )
        .returning({
          itemId: shareLinks.itemId,
          createdBy: shareLinks.createdBy,
          ciphertext: shareLinks.ciphertext,
          openCount: shareLinks.openCount,
          maxOpens: shareLinks.maxOpens,
        });
      if (!link) return null;
      if (link.openCount >= link.maxOpens) await tx.delete(shareLinks).where(eq(shareLinks.id, id));
      const [item] = await tx
        .select({ spaceId: items.spaceId })
        .from(items)
        .where(eq(items.id, link.itemId));
      await tx.insert(auditEvents).values({
        spaceId: item.spaceId,
        itemId: link.itemId,
        // Whose link it was, so only they get an alert.
        subjectId: link.createdBy,
        action: "link_opened",
        source: "server",
      });
      return { ciphertext: link.ciphertext, opensLeft: link.maxOpens - link.openCount };
    });
  },
);
