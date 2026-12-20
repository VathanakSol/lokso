import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import {
  account, auth, currentTokenHash, db, hashAuthKey, jar, KDF, key, newKeys, person,
  replaceCredentials, schema, security, startSession, stillConfirmed,
} from "./server-actions.ts";

const { users, sessions, invites } = schema;
const { restorePerson } = security;

test("a password change needs the old password, a code and matching key settings", async () => {
  const me = await person();
  const before = await me.read();
  assert.equal((await account.changePassword(key(), me.codes[0], newKeys())).ok, false);
  assert.equal(await me.logged("confirm_failed"), 1);
  assert.equal((await account.changePassword(me.authKey, "AAAAA-AAAAA", newKeys())).ok, false);
  const weak = { ...newKeys(), kdf: { ...KDF, iterations: 1 } };
  assert.equal((await account.changePassword(me.authKey, me.codes[0], weak)).ok, false);
  const { kdf: _, ...missing } = newKeys();
  assert.ok(_);
  assert.equal((await account.changePassword(me.authKey, me.codes[0], missing as never)).ok, false);
  assert.deepEqual(await me.read(), before);
  assert.equal(await me.codesLeft(), 8);
});

test("a password change ends every other session and leaves recovery alone", async () => {
  const me = await person();
  const row = await me.read();
  const mine = jar.get("session")!;
  for (const stage of ["active", "totp", "recovery_reset"] as const) {
    jar.delete("session");
    await startSession(row, stage);
  }
  jar.set("session", mine);
  const next = newKeys();
  assert.deepEqual(await account.changePassword(me.authKey, me.codes[0], next), { ok: true });
  const after = await me.read();
  assert.equal(after.authHash, hashAuthKey(next.authKey));
  assert.equal(after.wrappedAccountKey, next.wrappedAccountKey);
  assert.equal(after.kdfSalt, next.kdfSalt);
  assert.equal(after.recoveryAuthHash, "recovery-hash");
  assert.equal(after.recoveryWrappedAccountKey, "recovery-copy");
  const left = await db.select().from(sessions).where(eq(sessions.userId, me.id));
  assert.deepEqual(left.map((each) => each.tokenHash), [await currentTokenHash()]);
  assert.equal(left[0].credentialVersion, after.credentialVersion);
  assert.equal(await me.logged("password_changed"), 1);
  assert.equal((await account.changePassword(me.authKey, me.codes[1], newKeys())).ok, false);
});

test("only one of two changes wins, and none after a removal", async () => {
  const me = await person();
  const row = await me.read();
  const change = (authHash: string) =>
    replaceCredentials(row, { authHash }, { action: "password_changed" });
  assert.equal(await change("first"), true);
  const cookie = jar.get("session");
  assert.equal(await change("second"), false);
  assert.equal(jar.get("session"), cookie);
  assert.equal((await me.read()).authHash, "first");
  assert.equal(await stillConfirmed(db, row), false);

  const current = await me.read();
  assert.equal(await stillConfirmed(db, current), true);
  await db.update(users).set({ removedAt: new Date() }).where(eq(users.id, me.id));
  assert.equal(await stillConfirmed(db, current), false);
  assert.equal(await replaceCredentials(current, { authHash: "x" }, { action: "password_changed" }), false);
});

test("an error part way through changes nothing", async () => {
  const me = await person();
  const before = await me.read();
  const cookie = jar.get("session");
  const broken = { action: null as never };
  await assert.rejects(replaceCredentials(before, { authHash: "half" }, broken));
  assert.deepEqual(await me.read(), before);
  assert.equal(jar.get("session"), cookie);
  assert.equal(await db.$count(sessions, eq(sessions.userId, me.id)), 1);
});

test("someone with only the password cannot stop the owner changing it", async () => {
  const me = await person();
  const mine = jar.get("session")!;
  jar.delete("session");
  await startSession(await me.read(), "totp");
  for (let tries = 0; tries < 11; tries++) await auth.verifyTotp("000000");
  const blocked = await auth.verifyTotp(me.codes[0]);
  assert.ok(!blocked.ok && blocked.error.startsWith("Too many"));
  jar.set("session", mine);
  assert.equal((await account.changePassword(me.authKey, me.codes[0], newKeys())).ok, true);
});

test("inviting and restoring need an admin, the password and a code", async () => {
  const gone = await person();
  await db.update(users).set({ removedAt: new Date() }).where(eq(users.id, gone.id));
  const email = "new@example.invalid";

  const member = await person();
  assert.equal((await account.createInvite(email, member.authKey, member.codes[0])).ok, false);
  assert.equal((await restorePerson(gone.id, member.authKey, member.codes[0])).ok, false);
  assert.equal(await member.codesLeft(), 8);

  const admin = await person(true);
  assert.equal((await account.createInvite(email, key(), admin.codes[0])).ok, false);
  assert.equal((await account.createInvite(email, admin.authKey, "AAAAA-AAAAA")).ok, false);
  assert.equal((await restorePerson(gone.id, key(), admin.codes[0])).ok, false);
  assert.equal((await restorePerson(gone.id, admin.authKey, "AAAAA-AAAAA")).ok, false);
  assert.equal(await db.$count(invites), 0);
  assert.ok((await gone.read()).removedAt);

  assert.equal((await account.createInvite(email, admin.authKey, admin.codes[0])).ok, true);
  assert.equal((await restorePerson(gone.id, admin.authKey, admin.codes[0])).ok, false);
  assert.equal((await restorePerson(gone.id, admin.authKey, admin.codes[1])).ok, true);
  assert.equal(await db.$count(invites), 1);
  assert.equal((await gone.read()).removedAt, null);
});
