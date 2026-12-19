import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { alertText, dismiss, groupAlerts, parseSeen, rememberMine } from "../lib/alerts.ts";
import {
  account, auth, db, hashAuthKey, jar, key, newKeys, openTotpSecret, person, schema, security,
  startSession, totpCode,
} from "./server-actions.ts";

const { auditEvents, items, spaceMembers, spaces } = schema;
const nothing = parseSeen(null);
const DAY = 24 * 60 * 60_000;
const log = (actorId: string | null, action: string, more = {}) =>
  db.insert(auditEvents).values({ actorId, action, source: "server", ...more });
const load = async () => {
  const data = await security.loadAlerts(nothing);
  assert.ok(data);
  return data;
};

test("this browser's own sign-in is not an alert, another one is", async () => {
  const me = await person();
  // Signs in for real, so the event and the session are made the way the app makes them.
  jar.delete("session");
  await startSession(await me.read(), "totp");
  assert.equal((await auth.verifyTotp(me.codes[1])).ok, true);
  await db.delete(auditEvents).where(eq(auditEvents.action, "backup_code_used"));
  const data = await load();
  assert.equal(data.events.length, 1);
  assert.deepEqual(groupAlerts(data, nothing), []);
  const seen = rememberMine(nothing, data);

  // At the same moment, so nothing but the session can tell them apart.
  await log(me.id, "signed_in", { createdAt: new Date(data.events[0].at) });
  const alerts = groupAlerts(await load(), seen);
  assert.deepEqual(alerts.map(({ action, count }) => [action, count]), [["signed_in", 1]]);

  // A password change starts a new session here. The first sign-in must not come back as an alert.
  assert.equal((await account.changePassword(me.authKey, me.codes[0], newKeys())).ok, true);
  const after = groupAlerts(await load(), seen);
  assert.deepEqual(after.map((each) => each.action).sort(), ["backup_code_used", "password_changed", "signed_in"]);
  assert.equal(after.find((each) => each.action === "signed_in")?.count, 1);
});

test("a dismissed alert stays away until it happens again", async () => {
  const me = await person();
  await log(me.id, "phone_changed");
  const first = await load();
  const seen = dismiss(nothing, groupAlerts(first, nothing)[0], first);
  assert.deepEqual(groupAlerts(first, seen), []);
  assert.deepEqual(parseSeen(JSON.stringify(seen)), seen);
  await log(me.id, "phone_changed");
  assert.equal(groupAlerts(await load(), seen)[0].count, 1);
});

test("failed tries count from three, and cannot hide other alerts", async () => {
  const me = await person();
  await log(me.id, "account_recovered", { createdAt: new Date(Date.now() - DAY) });
  for (let tries = 0; tries < 2; tries++) await log(me.id, "sign_in_failed");
  assert.deepEqual(groupAlerts(await load(), nothing).map((each) => each.action), ["account_recovered"]);
  for (let tries = 0; tries < 300; tries++) await log(me.id, "two_step_failed");
  for (let tries = 0; tries < 3; tries++) await log(me.id, "confirm_failed");
  const data = await load();
  const alerts = groupAlerts(data, nothing);
  assert.deepEqual(alerts.map((each) => each.action), ["guessed", "failed", "account_recovered"]);
  const failed = alerts[1];
  assert.equal(failed.count, 302);
  assert.match(alertText(failed, ""), /302 times/);
  const seen = dismiss(nothing, failed, data);
  assert.equal(groupAlerts(await load(), seen).length, 2);
  assert.equal((await security.loadAlerts(seen))?.failed.count, 0);
});

test("people only get alerts about their own account and their own links", async () => {
  const other = await person();
  const me = await person(true);
  await log(other.id, "password_changed");
  await log(me.id, "phone_changed", { createdAt: new Date(Date.now() - 31 * DAY) });
  assert.deepEqual((await load()).events, []);

  const spaceId = randomUUID();
  const [mine, theirs] = [randomUUID(), randomUUID()];
  await db.insert(spaces).values({ id: spaceId, encryptedName: "", createdBy: me.id });
  await db.insert(spaceMembers).values({ spaceId, userId: me.id, role: "manage" });
  for (const id of [mine, theirs]) {
    await db.insert(items).values({ id, spaceId, encryptedData: "", keyVersion: 1, createdBy: me.id });
  }
  await log(null, "link_opened", { spaceId, itemId: mine, subjectId: me.id });
  // Someone else's link, also to an item this person made a link for.
  for (const itemId of [mine, theirs]) {
    await log(null, "link_opened", { spaceId, itemId, subjectId: other.id });
  }
  await log(me.id, "account_recovered", { createdAt: new Date(Date.now() - DAY) });
  assert.equal((await load()).events.length, 2);
  const flood = Array.from({ length: 250 }, () => ({
    actorId: null, action: "link_opened", source: "server" as const, spaceId, itemId: mine, subjectId: me.id,
  }));
  await db.insert(auditEvents).values(flood);
  const flooded = groupAlerts(await load(), nothing).map((each) => each.action);
  assert.deepEqual(flooded, ["link_opened", "account_recovered"]);
  await db.delete(auditEvents).where(eq(auditEvents.actorId, me.id));
  await db.delete(auditEvents).where(and(eq(auditEvents.subjectId, me.id), eq(auditEvents.action, "link_opened")));
  await log(null, "link_opened", { spaceId, itemId: mine, subjectId: me.id });
  assert.deepEqual((await load()).events.map((event) => event.itemId), [mine]);
  await db.delete(spaceMembers).where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, me.id)));
  assert.deepEqual((await load()).events, []);

  jar.delete("session");
  assert.equal(await security.loadAlerts(nothing), null);
});

test("damaged saved data falls back to showing everything", () => {
  for (const bad of ["not json", "null", '{"ids":5,"failedUntil":"x"}', "[]"]) {
    assert.deepEqual(parseSeen(bad), nothing);
  }
});

test("a right password without a code is an alert, unless the same browser finishes", async () => {
  const me = await person();
  const { email } = await me.read();
  const mine = jar.get("session")!;
  const unfinished = () => me.logged("sign_in_unfinished");
  const later = async () => {
    await db.update(auditEvents).set({ createdAt: new Date(Date.now() - 11 * 60_000) })
      .where(and(eq(auditEvents.actorId, me.id), eq(auditEvents.action, "sign_in_unfinished")));
    jar.set("session", mine);
    return groupAlerts(await load(), nothing).map((each) => each.action);
  };
  // The owner starts twice, then finishes.
  jar.delete("session");
  for (let tries = 0; tries < 2; tries++) assert.equal((await auth.signIn(email, me.authKey)).ok, true);
  assert.equal(await unfinished(), 1);
  assert.equal((await auth.verifyTotp(me.codes[0])).ok, true);
  assert.equal(await unfinished(), 0);

  // A stranger has the password only, and then signs in as someone else in the same browser.
  jar.delete("session");
  await auth.signIn(email, me.authKey);
  await auth.verifyTotp("000000");
  assert.equal(await unfinished(), 1);
  const stranger = await person();
  assert.ok(stranger);
  assert.equal(await unfinished(), 1);
  assert.ok((await later()).includes("sign_in_unfinished"));
});

test("recovery has its own code limit, and finishing it leaves no unfinished sign-in", async () => {
  const me = await person();
  const { email } = await me.read();
  const recoveryKey = key();
  await db.update(schema.users).set({ recoveryAuthHash: hashAuthKey(recoveryKey) })
    .where(eq(schema.users.id, me.id));
  jar.delete("session");
  await auth.signIn(email, me.authKey);
  for (let tries = 0; tries < 11; tries++) await auth.verifyTotp("000000");
  jar.delete("session");
  assert.equal((await auth.startRecovery(email, recoveryKey)).ok, true);
  assert.equal((await auth.verifyRecoveryTotp(me.codes[0])).ok, true);
  assert.equal(await me.logged("sign_in_unfinished"), 2);
  const recovery = { recoveryAuthKey: key(), recoveryWrappedAccountKey: newKeys().wrappedAccountKey };
  const next = newKeys();
  assert.equal((await auth.completeRecovery({ ...next, ...recovery })).ok, true);
  assert.equal(await me.logged("sign_in_unfinished"), 1);
  const after = await me.read();
  assert.equal(after.authHash, hashAuthKey(next.authKey));
  assert.equal(after.recoveryAuthHash, hashAuthKey(recovery.recoveryAuthKey));
  assert.equal(await me.logged("account_recovered"), 1);
});

test("an expired or replaced phone change is refused", async () => {
  const me = await person();
  assert.equal((await account.startPhoneChange(me.authKey, me.codes[0])).ok, true);
  const before = await me.read();
  await db.update(schema.users).set({ pendingTotpExpiresAt: new Date(0) }).where(eq(schema.users.id, me.id));
  const secret = openTotpSecret(before.pendingTotpSecret!, me.id);
  const code = () => totpCode(secret, Math.floor(Date.now() / 30_000));
  assert.equal((await account.finishPhoneChange(code())).ok, false);
  assert.equal((await me.read()).totpSecret, before.totpSecret);
  await db.update(schema.users).set({ pendingTotpExpiresAt: new Date(Date.now() + DAY) }).where(eq(schema.users.id, me.id));
  assert.equal((await account.finishPhoneChange(code())).ok, true);
  assert.equal((await me.read()).totpSecret, before.pendingTotpSecret);
});
