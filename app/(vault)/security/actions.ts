"use server";

import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { getDb } from "@/db";
import { safely } from "@/db/safely";
import {
  accessRequests,
  auditEvents,
  contacts,
  items,
  phoneResets,
  sessions,
  shareLinks,
  spaceKeys,
  spaceMembers,
  spaces,
  users,
} from "@/db/schema";
import { confirmIdentity } from "@/lib/auth/confirm";
import { stillConfirmed } from "@/lib/auth/credentials";
import { emailOwner } from "@/lib/auth/notify";
import { openResets, RESET_WAIT, RESET_WINDOW } from "@/lib/auth/phone-reset";
import {
  currentTokenHash,
  getSessionUser,
  PENDING_LIFETIME,
  UNFINISHED,
} from "@/lib/auth/session";
import { listDevices, revokeDevices } from "@/db/session-devices";
import { ACTIVITY_KINDS, type ActivityKind, FAILED_ACTIONS } from "@/lib/activity";
import { ALERT_ACTIONS, ALERT_DAYS, type AlertData, MOST_TRIES } from "@/lib/alerts";
import { isId } from "@/lib/input";
import { findItem, notExpired, type Reader } from "@/lib/spaces";

// Every export here is a public endpoint: each one checks the session and the role itself.

type Failure = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Failure;

const fail = (error: string): Failure => ({ ok: false, error });
const INVALID = "Please check what you entered and try again.";
const SIGNED_OUT = "You’ve been signed out. Please sign in again.";
const NOT_ADMIN = "Only an admin can do that.";
const WEEK = 7 * 24 * 60 * 60_000;
const PAGE = 50;

export const loadSessions = safely(async () => {
  const hash = await currentTokenHash();
  return hash ? listDevices(getDb(), hash) : null;
});

export const signOutSessions = safely(async (target: string) => {
  const hash = await currentTokenHash();
  return hash ? revokeDevices(getDb(), hash, target) : false;
});

/** Things on the user's own account to check, and openings of private links they made. */
export const loadAlerts = safely(
  async (since: { failedUntil: number; guessedUntil: number }): Promise<AlertData | null> => {
    const user = await getSessionUser("active");
    const hash = await currentTokenHash();
    if (
      !user ||
      !hash ||
      !Number.isSafeInteger(since?.failedUntil) ||
      !Number.isSafeInteger(since.guessedUntil)
    ) {
      return null;
    }
    const db = getDb();
    const start = Date.now() - ALERT_DAYS * 24 * 60 * 60_000;
    // Each kind has its own limit, so that making many of one cannot push out another.
    const newest = (which: SQL | undefined) =>
      db
        .select({
          id: auditEvents.id,
          at: auditEvents.createdAt,
          action: auditEvents.action,
          itemId: auditEvents.itemId,
          device: sessions.device,
        })
        .from(auditEvents)
        .leftJoin(sessions, eq(sessions.publicId, auditEvents.id))
        .where(and(gt(auditEvents.createdAt, new Date(start)), which))
        .orderBy(desc(auditEvents.createdAt))
        .limit(200);
    const tries = async (actions: string[], after: number) => {
      const recent = db
        .select({ at: auditEvents.createdAt })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.actorId, user.id),
            inArray(auditEvents.action, actions),
            gt(auditEvents.createdAt, new Date(Math.max(start, after))),
          ),
        )
        .orderBy(desc(auditEvents.createdAt))
        .limit(MOST_TRIES)
        .as("recent");
      const [row] = await db
        .select({
          count: sql<number>`count(*)`,
          last: sql<number>`coalesce(max(${recent.at}), 0)`,
        })
        .from(recent);
      return row;
    };
    const mySpaces = db
      .select({ id: spaceMembers.spaceId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.userId, user.id), notExpired()));
    const [[session], account, unfinished, links, failed, guessed] = await Promise.all([
      db.select({ id: sessions.publicId }).from(sessions).where(eq(sessions.tokenHash, hash)),
      newest(
        or(
          and(eq(auditEvents.actorId, user.id), inArray(auditEvents.action, ALERT_ACTIONS)),
          and(eq(auditEvents.subjectId, user.id), eq(auditEvents.action, "phone_reset_approved")),
        ),
      ),
      newest(
        and(
          eq(auditEvents.actorId, user.id),
          eq(auditEvents.action, UNFINISHED),
          // They may still be typing the code.
          lt(auditEvents.createdAt, new Date(Date.now() - PENDING_LIFETIME)),
        ),
      ),
      newest(
        and(
          eq(auditEvents.action, "link_opened"),
          eq(auditEvents.subjectId, user.id),
          inArray(auditEvents.spaceId, mySpaces),
        ),
      ),
      tries(FAILED_ACTIONS.filter((action) => action !== "confirm_failed"), since.failedUntil),
      tries(["confirm_failed"], since.guessedUntil),
    ]);
    if (!session) return null;
    return {
      events: [...account, ...unfinished, ...links].map((event) => ({
        ...event,
        at: event.at.getTime(),
        mine: event.id === session.id,
      })),
      failed,
      guessed,
    };
  },
);

export type ActivityEvent = {
  id: string;
  at: number;
  action: string;
  source: "server" | "client";
  actorId: string | null;
  actor: string | null;
  subjectId: string | null;
  subject: string | null;
  spaceId: string | null;
  itemId: string | null;
};
export type ActivityPage = { events: ActivityEvent[]; more: boolean };

/**
 * What happened in this user's spaces and to their own account. Admins also see other people's
 * sign-ins, but never anything from spaces they do not belong to.
 */
export const loadActivity = safely(
  async (input: {
    kind: ActivityKind;
    thisWeek: boolean;
    after: { at: number; id: string } | null;
  }): Promise<ActivityPage | null> => {
    if (
      !Object.hasOwn(ACTIVITY_KINDS, input?.kind) ||
      typeof input.thisWeek !== "boolean" ||
      !(input.after === null || (Number.isSafeInteger(input.after?.at) && isId(input.after.id)))
    ) {
      return null;
    }
    const user = await getSessionUser("active");
    if (!user) return null;

    const db = getDb();
    const { after } = input;
    const actions = ACTIVITY_KINDS[input.kind];
    const subjects = alias(users, "subjects");
    const mySpaces = db
      .select({ id: spaceMembers.spaceId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.userId, user.id), notExpired()));
    const rows = await db
      .select({
        id: auditEvents.id,
        at: auditEvents.createdAt,
        action: auditEvents.action,
        source: auditEvents.source,
        actorId: auditEvents.actorId,
        actor: users.name,
        subjectId: auditEvents.subjectId,
        subject: subjects.name,
        spaceId: auditEvents.spaceId,
        itemId: auditEvents.itemId,
      })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorId))
      .leftJoin(subjects, eq(subjects.id, auditEvents.subjectId))
      .where(
        and(
          or(
            inArray(auditEvents.spaceId, mySpaces),
            // The space is gone, so each person who was in it has their own event.
            and(eq(auditEvents.action, "space_deleted"), eq(auditEvents.subjectId, user.id)),
            and(
              isNull(auditEvents.spaceId),
              user.isAdmin ? undefined : eq(auditEvents.actorId, user.id),
            ),
          ),
          actions ? inArray(auditEvents.action, actions) : undefined,
          input.thisWeek ? gt(auditEvents.createdAt, new Date(Date.now() - WEEK)) : undefined,
          after
            ? or(
                lt(auditEvents.createdAt, new Date(after.at)),
                and(eq(auditEvents.createdAt, new Date(after.at)), lt(auditEvents.id, after.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(PAGE + 1);
    return {
      events: rows.slice(0, PAGE).map((row) => ({ ...row, at: row.at.getTime() })),
      more: rows.length > PAGE,
    };
  },
);

// --- Teammates who lost their phone and backup codes. Admins only. ---

export const loadPhoneResets = safely(async () => {
  const user = await getSessionUser("active");
  if (!user?.isAdmin) return null;
  return (await openResets(user.id)).map((each) => ({
    ...each,
    askedAt: each.askedAt.getTime(),
    readyAt: each.readyAt?.getTime() ?? null,
  }));
});
export type PhoneReset = NonNullable<Awaited<ReturnType<typeof loadPhoneResets>>>[number];

const RESET_CHANGED = "This request has changed. Close this and look again.";

/** `codeStart` is what the admin compared, so a newer request cannot be approved by mistake. */
export const approvePhoneReset = safely(
  async (userId: string, codeStart: string, authKey: string, code: string): Promise<Result> => {
    if (!isId(userId) || typeof codeStart !== "string") return fail(INVALID);
    const signedIn = await getSessionUser("active");
    if (!signedIn) return fail(SIGNED_OUT);
    if (!signedIn.isAdmin) return fail(NOT_ADMIN);
    if (userId === signedIn.id) return fail("Another admin has to approve yours.");
    const confirmed = await confirmIdentity(authKey, code);
    if (!("user" in confirmed)) return confirmed;
    const { user } = confirmed;
    const result = await getDb().transaction(async (tx): Promise<Result> => {
      if (!(await stillConfirmed(tx, user))) return fail(SIGNED_OUT);
      const [person] = await tx
        .select({ credentialVersion: users.credentialVersion })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.removedAt)));
      if (!person) return fail(RESET_CHANGED);
      const readyAt = new Date(Date.now() + RESET_WAIT);
      const expiresAt = new Date(readyAt.getTime() + RESET_WINDOW);
      const approved = await tx
        .update(phoneResets)
        .set({ approvedBy: user.id, readyAt, expiresAt })
        .where(
          and(
            eq(phoneResets.userId, userId),
            eq(phoneResets.codeStart, codeStart),
            eq(phoneResets.credentialVersion, person.credentialVersion),
            isNull(phoneResets.readyAt),
            gt(phoneResets.expiresAt, new Date()),
          ),
        )
        .returning({ userId: phoneResets.userId });
      if (!approved.length) return fail(RESET_CHANGED);
      await tx.insert(auditEvents).values({
        actorId: user.id,
        subjectId: userId,
        action: "phone_reset_approved",
        source: "server",
      });
      return { ok: true };
    });
    if (result.ok) emailOwner(userId, "phone_reset_approved");
    return result;
  },
);

/** Also stops one that was approved, until it is used. */
export const declinePhoneReset = safely(
  async (userId: string, codeStart: string): Promise<Result> => {
    if (!isId(userId) || typeof codeStart !== "string") return fail(INVALID);
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    if (!user.isAdmin) return fail(NOT_ADMIN);
    return getDb().transaction(async (tx) => {
      const ended = await tx
        .delete(phoneResets)
        .where(
          and(
            eq(phoneResets.userId, userId),
            eq(phoneResets.codeStart, codeStart),
            ne(phoneResets.userId, user.id),
          ),
        )
        .returning({ userId: phoneResets.userId });
      if (!ended.length) return fail(RESET_CHANGED);
      await tx.insert(auditEvents).values({
        actorId: user.id,
        subjectId: userId,
        action: "phone_reset_declined",
        source: "server",
      });
      return { ok: true };
    });
  },
);

// --- People who left the team. Admins only. ---

export type TeamPerson = { id: string; name: string; email: string; removed: boolean };

export const loadTeam = safely(async (): Promise<TeamPerson[] | null> => {
  const user = await getSessionUser("active");
  if (!user?.isAdmin) return null;
  const people = await getDb()
    .select({ id: users.id, name: users.name, email: users.email, removedAt: users.removedAt })
    .from(users)
    .where(and(isNotNull(users.totpConfirmedAt), ne(users.id, user.id), eq(users.isAdmin, false)))
    .orderBy(users.name);
  return people.map(({ removedAt, ...person }) => ({ ...person, removed: removedAt !== null }));
});

/**
 * What happens to each space when this person goes. Where they are the only manager, someone who
 * stays takes over. Editors come first, so an admin does not gain control where others could.
 */
async function planDeparture(db: Reader, userId: string, adminId: string) {
  const mine = await db
    .select({ spaceId: spaceMembers.spaceId, role: spaceMembers.role })
    .from(spaceMembers)
    .where(eq(spaceMembers.userId, userId));
  const spaceIds = mine.map((each) => each.spaceId);
  const others = !spaceIds.length
    ? []
    : await db
        .select({
          spaceId: spaceMembers.spaceId,
          userId: spaceMembers.userId,
          name: users.name,
          role: spaceMembers.role,
          expiresAt: spaceMembers.expiresAt,
          // Someone who never checked the sender's safety code cannot open the space yet.
          canOpen: sql<boolean>`exists (
            select 1 from ${spaceKeys} k where k.spaceId = ${spaceMembers.spaceId}
              and k.userId = ${spaceMembers.userId} and (k.senderId is null or exists (
                select 1 from ${contacts} c where c.userId = k.userId and c.contactId = k.senderId))
          )`.mapWith(Boolean),
        })
        .from(spaceMembers)
        .innerJoin(users, eq(users.id, spaceMembers.userId))
        .where(
          and(
            inArray(spaceMembers.spaceId, spaceIds),
            ne(spaceMembers.userId, userId),
            isNull(users.removedAt),
            notExpired(),
          ),
        )
        .orderBy(spaceMembers.createdAt, spaceMembers.userId);

  const leaving: string[] = [];
  /** Only people with an end date are left, and they cannot manage a space. */
  const stuck: string[] = [];
  const heirs: { spaceId: string; userId: string; name: string }[] = [];
  for (const { spaceId, role } of mine) {
    const here = others.filter((each) => each.spaceId === spaceId);
    if (role === "manage" && !here.length) continue; // Only theirs: kept as it is.
    if (role === "manage" && !here.some((each) => each.role === "manage")) {
      const rank = (each: (typeof here)[number]) =>
        (each.canOpen ? 4 : 0) + (each.role === "edit" ? 2 : 0) + (each.userId === adminId ? 1 : 0);
      const [heir] = here.filter((each) => !each.expiresAt).sort((a, b) => rank(b) - rank(a));
      if (!heir) {
        stuck.push(spaceId);
        continue;
      }
      heirs.push({ spaceId, userId: heir.userId, name: heir.name });
    }
    leaving.push(spaceId);
  }
  // Lets the server notice if anything changed after the admin saw the plan.
  const version = createHash("sha256")
    .update(
      JSON.stringify([
        leaving.toSorted(),
        stuck.toSorted(),
        heirs.map((h) => h.spaceId + h.userId).sort(),
      ]),
    )
    .digest("base64url");
  return { leaving, stuck, heirs, version };
}

type Used = {
  /**
   * Passwords they used or changed, in spaces this admin can open, latest first. Without the time:
   * it may be from before the item was moved here, out of a space this admin cannot see.
   */
  used: { itemId: string }[];
  /** How many more there are in spaces this admin cannot open. */
  usedElsewhere: number;
  /** How many more were deleted since. They may still work on the real sites. */
  usedDeleted: number;
};

/** What each of these people used, as far as this admin may know. */
async function usedBy(db: Reader, userIds: string[], adminId: string): Promise<Map<string, Used>> {
  const [touched, made, mySpaces] = await Promise.all([
    db
      .select({
        userId: auditEvents.actorId,
        itemId: items.id,
        // Null when the item was deleted.
        spaceId: items.spaceId,
        at: sql<number>`max(${auditEvents.createdAt})`,
      })
      .from(auditEvents)
      .leftJoin(items, eq(items.id, auditEvents.itemId))
      .where(
        and(
          inArray(auditEvents.actorId, userIds),
          isNotNull(auditEvents.itemId),
          inArray(auditEvents.action, [
            "item_created",
            "item_updated",
            "item_moved_out",
            "password_copied",
            "password_viewed",
            "code_copied",
            "key_copied",
            "key_viewed",
            "link_created",
          ]),
        ),
      )
      .groupBy(auditEvents.actorId, auditEvents.itemId),
    db
      .select({
        userId: items.createdBy,
        itemId: items.id,
        spaceId: items.spaceId,
        at: items.createdAt,
      })
      .from(items)
      .where(inArray(items.createdBy, userIds)),
    db
      .select({ id: spaceMembers.spaceId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.userId, adminId), notExpired())),
  ]);
  const mine = new Set(mySpaces.map((space) => space.id));
  return new Map(
    userIds.map((userId) => {
      const theirs = touched.filter((each) => each.userId === userId);
      const events = theirs.flatMap(({ itemId, spaceId, at }) =>
        itemId && spaceId ? [{ itemId, spaceId, at }] : [],
      );
      const listed = new Set(events.map((each) => each.itemId));
      const all = [
        ...events,
        ...made
          .filter((each) => each.userId === userId && !listed.has(each.itemId))
          .map((each) => ({ ...each, at: each.at.getTime() })),
      ];
      const visible = all.filter((each) => mine.has(each.spaceId));
      return [
        userId,
        {
          used: visible.sort((a, b) => b.at - a.at).map(({ itemId }) => ({ itemId })),
          usedElsewhere: all.length - visible.length,
          usedDeleted: theirs.length - events.length,
        },
      ];
    }),
  );
}

export type ChangeList = Used & {
  id: string;
  name: string;
  removedAt: number;
  /** The latest tick, or removal of one, for each item since then. */
  ticks: { itemId: string; done: boolean; at: number }[];
  /** They asked for a backup of a whole space, which holds more than the list does. */
  madeBackup: boolean;
};

/** For each person removed from the team, the passwords they knew. Admins only. */
export const loadChangeLists = safely(async (): Promise<ChangeList[] | null> => {
  const user = await getSessionUser("active");
  if (!user?.isAdmin) return null;
  const db = getDb();
  const people = await db
    .select({ id: users.id, name: users.name, removedAt: users.removedAt })
    .from(users)
    .where(isNotNull(users.removedAt))
    .orderBy(desc(users.removedAt));
  if (!people.length) return [];
  const ids = people.map((person) => person.id);
  const [used, ticks, backups] = await Promise.all([
    usedBy(db, ids, user.id),
    db
      .select({
        userId: auditEvents.subjectId,
        itemId: auditEvents.itemId,
        action: auditEvents.action,
        at: auditEvents.createdAt,
      })
      .from(auditEvents)
      .where(
        and(
          inArray(auditEvents.subjectId, ids),
          inArray(auditEvents.action, ["change_checked", "change_unchecked"]),
        ),
      )
      .orderBy(auditEvents.createdAt, sql`rowid`),
    db
      .selectDistinct({ userId: auditEvents.actorId })
      .from(auditEvents)
      .where(and(inArray(auditEvents.actorId, ids), eq(auditEvents.action, "backup_authorized"))),
  ]);
  return people.flatMap(({ id, name, removedAt }) => {
    if (!removedAt) return [];
    const latest = new Map<string, { done: boolean; at: number }>();
    for (const tick of ticks) {
      // Someone let back in and removed again may have seen the newer password too.
      if (tick.userId !== id || !tick.itemId || tick.at < removedAt) continue;
      latest.set(tick.itemId, { done: tick.action === "change_checked", at: tick.at.getTime() });
    }
    const list = used.get(id)!;
    const visible = new Set(list.used.map((each) => each.itemId));
    return [{
      id, name, removedAt: removedAt.getTime(), ...list,
      ticks: [...latest].flatMap(([itemId, tick]) => (visible.has(itemId) ? [{ itemId, ...tick }] : [])),
      madeBackup: backups.some((each) => each.userId === id),
    }];
  });
});

/** Ticks a password off someone's list, or puts it back. It stays in the activity log. */
export const checkChange = safely(
  async (userId: string, itemId: string, done: boolean): Promise<Result> => {
    if (!isId(userId) || !isId(itemId) || typeof done !== "boolean") return fail(INVALID);
    const user = await getSessionUser("active");
    if (!user) return fail(SIGNED_OUT);
    if (!user.isAdmin) return fail(NOT_ADMIN);
    return getDb().transaction(async (tx) => {
      const [person] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, userId), isNotNull(users.removedAt)));
      const item =
        (await findItem(itemId, user.id, ["view", "edit", "manage"], tx)) ??
        (await findItem(itemId, user.id, ["manage"], tx, "trash"));
      if (!person || !item) return fail("This list has changed. Please reload the page.");
      await tx.insert(auditEvents).values({
        actorId: user.id,
        spaceId: item.spaceId,
        itemId,
        subjectId: userId,
        action: done ? "change_checked" : "change_unchecked",
        source: "server",
      });
      return { ok: true };
    });
  },
);

export type Departure = Used & {
  /** Who takes over spaces that would have no manager. */
  heirs: { id: string; name: string; spaces: number }[];
  /** Spaces nobody can take over. */
  stuck: number;
  version: string;
};

/** What an admin should know before and after removing someone. */
export const loadDeparture = safely(async (userId: string): Promise<Departure | null> => {
  if (!isId(userId)) return null;
  const user = await getSessionUser("active");
  if (!user?.isAdmin) return null;
  const db = getDb();
  const [used, plan] = await Promise.all([
    usedBy(db, [userId], user.id),
    planDeparture(db, userId, user.id),
  ]);
  return {
    ...used.get(userId)!,
    heirs: [...new Map(plan.heirs.map((each) => [each.userId, each.name]))].map(([id, name]) => ({
      id,
      name,
      spaces: plan.heirs.filter((each) => each.userId === id).length,
    })),
    stuck: plan.stuck.length,
    version: plan.version,
  };
});

/**
 * Turns off the account and ends its access to every shared space, all at once. Spaces only they
 * could see, or that nobody can take over, stay theirs in case they come back. `version` is from
 * `loadDeparture`, so the admin gets what they were shown.
 */
export const removePerson = safely(
  async (input: {
    userId: string;
    version: string;
    authKey: string;
    code: string;
  }): Promise<Result> => {
    if (!isId(input?.userId) || typeof input.version !== "string") return fail(INVALID);
    const signedIn = await getSessionUser("active");
    if (!signedIn) return fail(SIGNED_OUT);
    if (!signedIn.isAdmin) return fail(NOT_ADMIN);
    const confirmed = await confirmIdentity(input.authKey, input.code);
    if (!("user" in confirmed)) return confirmed;
    const { user } = confirmed;
    const { userId } = input;
    return getDb().transaction(async (tx) => {
      if (!(await stillConfirmed(tx, user))) return fail(SIGNED_OUT);
      const { leaving, stuck, heirs, version } = await planDeparture(tx, userId, user.id);
      if (version !== input.version) {
        return fail("Something changed in their spaces. Go back and check again.");
      }
      const removed = await tx
        .update(users)
        .set({ removedAt: new Date(), credentialVersion: sql`${users.credentialVersion} + 1` })
        .where(
          and(
            eq(users.id, userId),
            ne(users.id, user.id),
            eq(users.isAdmin, false),
            isNotNull(users.totpConfirmedAt),
            isNull(users.removedAt),
          ),
        )
        .returning({ id: users.id });
      if (!removed.length) return fail("That person can’t be removed. Reload the page to check.");
      await tx.delete(accessRequests).where(eq(accessRequests.userId, userId));
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      // Links from every space, including the ones only they could see.
      await tx.delete(shareLinks).where(eq(shareLinks.createdBy, userId));

      for (const heir of heirs) {
        await tx
          .update(spaceMembers)
          .set({ role: "manage" })
          .where(and(eq(spaceMembers.spaceId, heir.spaceId), eq(spaceMembers.userId, heir.userId)));
      }
      if (leaving.length) {
        await tx
          .delete(spaceMembers)
          .where(and(eq(spaceMembers.userId, userId), inArray(spaceMembers.spaceId, leaving)));
        await tx
          .delete(spaceKeys)
          .where(and(eq(spaceKeys.userId, userId), inArray(spaceKeys.spaceId, leaving)));
      }
      const exposed = [...leaving, ...stuck];
      if (exposed.length) {
        await tx.update(spaces).set({ needsNewKey: true }).where(inArray(spaces.id, exposed));
      }
      await tx.insert(auditEvents).values([
        { actorId: user.id, subjectId: userId, action: "person_removed", source: "server" },
        ...leaving.map((spaceId) => ({
          actorId: user.id,
          subjectId: userId,
          spaceId,
          action: "member_removed",
          source: "server" as const,
        })),
        ...heirs.map((heir) => ({
          actorId: user.id,
          subjectId: heir.userId,
          spaceId: heir.spaceId,
          action: "role_changed",
          source: "server" as const,
        })),
      ]);
      return { ok: true };
    });
  },
);

/** They can sign in again, but have to be added to shared spaces again. */
export const restorePerson = safely(
  async (userId: string, authKey: string, code: string): Promise<Result> => {
    if (!isId(userId)) return fail(INVALID);
    const signedIn = await getSessionUser("active");
    if (!signedIn) return fail(SIGNED_OUT);
    if (!signedIn.isAdmin) return fail(NOT_ADMIN);
    const confirmed = await confirmIdentity(authKey, code);
    if (!("user" in confirmed)) return confirmed;
    const { user } = confirmed;
    return getDb().transaction(async (tx) => {
      if (!(await stillConfirmed(tx, user))) return fail(SIGNED_OUT);
      const restored = await tx
        .update(users)
        .set({ removedAt: null })
        .where(and(eq(users.id, userId), isNotNull(users.removedAt)))
        .returning({ id: users.id });
      if (!restored.length) return fail("That person already has access.");
      await tx.insert(auditEvents).values({
        actorId: user.id,
        subjectId: userId,
        action: "person_restored",
        source: "server",
      });
      return { ok: true };
    });
  },
);
