import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import {
  account, auth, db, jar, newKeys, openTotpSecret, person, schema, security, startSession, totpCode,
} from "./server-actions.ts";

const { phoneResets, sessions, users } = schema;
const { approvePhoneReset, declinePhoneReset, loadPhoneResets } = security;
type Person = Awaited<ReturnType<typeof person>>;

/** A browser that gave the right master password, but no code yet. */
async function passwordStep(who: Person) {
  jar.delete("session");
  await startSession(await who.read(), "totp");
}
async function ask(who: Person) {
  await passwordStep(who);
  const asked = await auth.askPhoneReset();
  assert.ok(asked.ok);
  return asked.code;
}
async function as<T>(who: Person, work: () => Promise<T>) {
  const before = jar.get("session");
  jar.delete("session");
  await startSession(await who.read(), "active");
  const result = await work();
  if (before) jar.set("session", before);
  return result;
}
let used = 0;
const approve = (admin: Person, who: Person, code: string) =>
  as(admin, () => approvePhoneReset(who.id, code.slice(0, 4), admin.authKey, admin.codes[used++ % 8]));
const makeDue = (who: Person) =>
  db.update(phoneResets).set({ readyAt: new Date(Date.now() - 1000) }).where(eq(phoneResets.userId, who.id));
const waiting = (who: Person) => db.$count(phoneResets, eq(phoneResets.userId, who.id));
async function newPhoneCode(who: Person) {
  const { pendingTotpSecret } = await who.read();
  return totpCode(openTotpSecret(pendingTotpSecret!, who.id), Math.floor(Date.now() / 30_000));
}

test("asking needs the master password first, and another admin", async () => {
  const alone = await person();
  jar.delete("session");
  assert.equal((await auth.askPhoneReset()).ok, false);
  await startSession(await alone.read(), "active");
  assert.equal((await auth.askPhoneReset()).ok, false);
  await passwordStep(alone);
  const none = await auth.askPhoneReset();
  assert.ok(!none.ok && none.error.includes("doesn’t have one"));
  assert.equal(await waiting(alone), 0);
});

test("a lost phone is replaced only after approval and a day of waiting", async () => {
  const admin = await person(true);
  const me = await person();
  await startSession(await me.read(), "active");
  const before = await me.read();
  const code = await ask(me);
  assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  const [row] = await db.select().from(phoneResets).where(eq(phoneResets.userId, me.id));
  assert.ok(!JSON.stringify(row).includes(code.replaceAll("-", "")));

  assert.equal((await auth.startPhoneReset(code)).ok, false);
  assert.equal((await approve(admin, me, code)).ok, true);

  const early = await auth.startPhoneReset(code);
  assert.ok(early.ok && "readyAt" in early && early.readyAt > Date.now() + 23 * 60 * 60_000);
  assert.equal((await me.read()).pendingTotpSecret, null);
  assert.equal((await auth.finishPhoneReset(code, "000000")).ok, false);

  await makeDue(me);
  assert.equal((await auth.startPhoneReset("0000-0000-0000")).ok, false);
  const started = await auth.startPhoneReset(code.toLowerCase());
  assert.ok(started.ok && "secret" in started);
  assert.equal((await auth.finishPhoneReset(code, "not it")).ok, false);
  assert.equal((await me.read()).totpSecret, before.totpSecret);
  const done = await auth.finishPhoneReset(code, await newPhoneCode(me));
  assert.ok(done.ok);
  assert.equal(done.wrappedAccountKey, before.wrappedAccountKey);

  const after = await me.read();
  assert.notEqual(after.totpSecret, before.totpSecret);
  assert.equal(after.authHash, before.authHash);
  assert.equal(after.credentialVersion, before.credentialVersion + 1);
  assert.equal(await db.$count(sessions, eq(sessions.userId, me.id)), 1);
  assert.equal(await waiting(me), 0);
  assert.equal(await me.logged("phone_reset_used"), 1);
  // Only the new backup codes work.
  assert.equal(await me.codesLeft(), 8);
  await passwordStep(me);
  assert.equal((await auth.verifyTotp(me.codes[0])).ok, false);
  assert.equal((await auth.verifyTotp(done.codes[0])).ok, true);
});

test("only another admin who confirmed and compared the code can approve", async () => {
  const admin = await person(true);
  const member = await person();
  const me = await person();
  const code = await ask(me);
  const start = code.slice(0, 4);
  assert.equal((await approve(member, me, code)).ok, false);
  assert.equal(await as(member, loadPhoneResets), null);
  assert.equal((await as(member, () => declinePhoneReset(me.id, start))).ok, false);
  await as(admin, async () => {
    assert.equal((await approvePhoneReset(me.id, start, admin.authKey, "AAAAA-AAAAA")).ok, false);
    assert.equal((await approvePhoneReset(me.id, start, me.authKey, admin.codes[0])).ok, false);
    assert.equal((await approvePhoneReset(me.id, "!!!!", admin.authKey, admin.codes[1])).ok, false);
    const listed = (await loadPhoneResets())!.find((each) => each.userId === me.id)!;
    assert.deepEqual(Object.keys(listed).sort(), ["askedAt", "codeStart", "email", "name", "readyAt", "userId"]);
    assert.equal(listed.codeStart, start);
  });
  const [row] = await db.select().from(phoneResets).where(eq(phoneResets.userId, me.id));
  assert.equal(row.readyAt, null);

  // An admin's own request needs a different admin.
  const own = await ask(admin);
  const refused = await as(admin, () => approvePhoneReset(admin.id, own.slice(0, 4), admin.authKey, admin.codes[2]));
  assert.equal(refused.ok, false);
  assert.equal((await as(admin, () => declinePhoneReset(admin.id, own.slice(0, 4)))).ok, false);
});

test("asking again replaces a request, but never an approved one", async () => {
  const admin = await person(true);
  const me = await person();
  const first = await ask(me);
  const second = await ask(me);
  assert.equal((await approve(admin, me, first)).ok, false);
  assert.equal((await approve(admin, me, second)).ok, true);
  const again = await auth.askPhoneReset();
  assert.ok(!again.ok && again.error.includes("already approved"));
  await makeDue(me);
  assert.equal((await auth.startPhoneReset(first)).ok, false);
  assert.equal((await auth.startPhoneReset(second)).ok, true);
  assert.ok((await as(admin, () => declinePhoneReset(me.id, second.slice(0, 4)))).ok);
  await ask(me);
});

test("a working code, a new password or a decline ends the request, even at the last step", async () => {
  const admin = await person(true);
  for (const how of ["code", "password", "decline"]) {
    const me = await person();
    const code = await ask(me);
    assert.equal((await approve(admin, me, code)).ok, true);
    await makeDue(me);
    assert.ok((await auth.startPhoneReset(code)).ok);
    const phone = await newPhoneCode(me);
    const attacker = jar.get("session")!;
    if (how === "decline") {
      assert.ok((await as(admin, () => declinePhoneReset(me.id, code.slice(0, 4)))).ok);
    } else if (how === "code") {
      await passwordStep(me);
      assert.ok((await auth.verifyTotp(me.codes[0])).ok);
    } else {
      assert.ok((await as(me, () => account.changePassword(me.authKey, me.codes[0], newKeys()))).ok);
    }
    jar.set("session", attacker);
    const secret = (await me.read()).totpSecret;
    assert.equal((await auth.finishPhoneReset(code, phone)).ok, false, how);
    assert.equal((await me.read()).totpSecret, secret);
    assert.equal(await waiting(me), 0);
  }
});

test("an expired request and a removed person get nothing", async () => {
  const admin = await person(true);
  const me = await person();
  const code = await ask(me);
  await approve(admin, me, code);
  await makeDue(me);
  await db.update(phoneResets).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(phoneResets.userId, me.id));
  assert.equal((await auth.startPhoneReset(code)).ok, false);

  const gone = await person();
  const other = await ask(gone);
  await db.update(users).set({ removedAt: new Date() }).where(eq(users.id, gone.id));
  assert.equal((await auth.startPhoneReset(other)).ok, false);
  assert.equal((await approve(admin, gone, other)).ok, false);
});

test("guessing reset codes is limited", async () => {
  await person(true);
  const me = await person();
  const code = await ask(me);
  for (let tries = 0; tries < 10; tries++) await auth.startPhoneReset("0000-0000-0000");
  const blocked = await auth.startPhoneReset(code);
  assert.ok(!blocked.ok && blocked.error.startsWith("Too many"));
});
