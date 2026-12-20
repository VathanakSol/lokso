import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { db, person, schema } from "./server-actions.ts";

const { loadInbox } = await import("../app/(vault)/shared/collaboration.ts");
const { lastBackup, needsBackup } = await import("../lib/backups.ts");
const { auditEvents, spaceMembers, spaces } = schema;
const DAY = 24 * 60 * 60_000;

test("the reminder comes after 30 days, counted from the last backup or the space's start", () => {
  const now = 1_000 * DAY;
  const row = (last: number | null, createdAt = 0) => ({ spaceId: "a", last, createdAt });
  assert.equal(lastBackup(row(now), now), "Last backup: today");
  assert.equal(lastBackup(row(now - DAY), now), "Last backup: yesterday");
  assert.equal(lastBackup(row(now - 45 * DAY), now), "Last backup: 45 days ago");
  assert.equal(lastBackup(row(now + DAY), now), "Last backup: today");
  assert.equal(lastBackup(row(null), now), "Never backed up");
  assert.equal(needsBackup(row(now - 30 * DAY), now), false);
  assert.equal(needsBackup(row(now - 31 * DAY), now), true);
  assert.equal(needsBackup(row(null, now - DAY), now), false);
  assert.equal(needsBackup(row(null, now - 31 * DAY), now), true);
});

test("only managers get backup dates, and the newest one by anyone counts", async () => {
  const other = await person();
  const me = await person();
  const make = async (role: "view" | "manage") => {
    const id = randomUUID();
    await db.insert(spaces).values({ id, ownerId: other.id, encryptedName: "sealed" } as never);
    await db.insert(spaceMembers).values({ spaceId: id, userId: me.id, role } as never);
    return id;
  };
  const [mine, never, viewed] = [await make("manage"), await make("manage"), await make("view")];
  const newest = Math.floor(Date.now() / 1000) * 1000 - 5 * DAY;
  for (const spaceId of [mine, viewed]) {
    for (const at of [newest - 40 * DAY, newest]) {
      await db.insert(auditEvents).values({
        actorId: other.id, spaceId, action: "backup_authorized", source: "server", createdAt: new Date(at),
      });
    }
  }
  const inbox = await loadInbox();
  const last = new Map(inbox!.backups.map((row) => [row.spaceId, row.last]));
  assert.deepEqual([...last.keys()].sort(), [mine, never].sort());
  assert.equal(last.get(mine), newest);
  assert.equal(last.get(never), null);
  assert.equal(inbox!.phoneResets, 0);
});
