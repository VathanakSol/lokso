import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { account, auth, jar, key, newKeys, person, settled, startSession } from "./server-actions.ts";

type Sent = { to: string[]; subject: string; text: string; html: string };
let sent: Sent[] = [];
let answer: () => Response | Promise<Response>;
const subjects = (email?: string) =>
  sent.filter(({ to }) => !email || to.includes(email)).map(({ subject }) => subject);

beforeEach(() => {
  sent = [];
  jar.clear();
  answer = () => Response.json({ id: "synthetic" });
  process.env.RESEND_API_KEY = "synthetic-key";
  process.env.EMAIL_FROM = "Lokso <lokso@example.invalid>";
  process.env.APP_URL = "https://vault.example.invalid";
  mock.method(console, "error", () => {});
  mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    return answer();
  });
});
afterEach(async () => {
  await settled();
  mock.restoreAll();
  for (const name of ["RESEND_API_KEY", "EMAIL_FROM", "APP_URL"]) delete process.env[name];
});

const signIn = async (me: Awaited<ReturnType<typeof person>>, code: string) => {
  jar.delete("session");
  assert.ok((await auth.signIn((await me.read()).email, me.authKey)).ok);
  const result = await auth.verifyTotp(code);
  await settled();
  return result;
};

test("a first sign-in is emailed, and the same browser is not emailed about again", async () => {
  const me = await person();
  assert.ok((await signIn(me, me.codes[0])).ok);
  assert.deepEqual(subjects().sort(), [
    "Lokso: A backup code was used",
    "Lokso: New sign-in to your account",
    "Lokso: Your master password was used in a new browser",
  ]);
  for (const { to, text, html } of sent) {
    assert.deepEqual(to, [(await me.read()).email]);
    assert.ok(text.includes("https://vault.example.invalid/security"));
    for (const secret of [me.authKey, me.codes[0]]) assert.ok(!(text + html).includes(secret));
  }
  sent = [];
  assert.ok((await signIn(me, me.codes[1])).ok);
  assert.deepEqual(subjects(), ["Lokso: A backup code was used"]);

  // A browser from before a password change counts as new again. The one that changed it does not.
  const old = jar.get("known")!;
  const next = newKeys();
  assert.ok((await account.changePassword(me.authKey, me.codes[3], next)).ok);
  me.authKey = next.authKey;
  await settled();
  sent = [];
  await signIn(me, me.codes[4]);
  assert.ok(!subjects().includes("Lokso: New sign-in to your account"));
  jar.set("known", old);
  await signIn(me, me.codes[5]);
  assert.ok(subjects().includes("Lokso: New sign-in to your account"));

  // Someone else on this browser, and the same person on a new one.
  const other = await person();
  sent = [];
  await signIn(other, other.codes[0]);
  assert.ok(subjects().includes("Lokso: New sign-in to your account"));
  for (const name of [...jar.keys()]) jar.delete(name);
  sent = [];
  await signIn(me, me.codes[2]);
  assert.ok(subjects().includes("Lokso: New sign-in to your account"));
});

test("failed tries are emailed from the third one, once a day for each kind", async () => {
  const me = await person();
  const { email } = await me.read();
  jar.delete("session");
  for (let tries = 1; tries <= 6; tries++) {
    await auth.signIn(email, key());
    await settled();
    assert.equal(sent.length, tries < 3 ? 0 : 1);
  }
  await startSession(await me.read(), "totp");
  for (let tries = 0; tries < 6; tries++) {
    await auth.verifyTotp("000000");
    await settled();
  }
  assert.deepEqual(subjects(), [
    "Lokso: Someone is trying to get into your account",
    "Lokso: Someone may know your master password",
  ]);
  await auth.signIn("nobody@example.invalid", key());
  await settled();
  assert.equal(sent.length, 2);
});

test("a changed password and a lost phone are emailed, the second to admins too", async () => {
  const admin = await person(true);
  const me = await person();
  assert.ok((await account.changePassword(me.authKey, me.codes[0], newKeys())).ok);
  await settled();
  assert.ok(subjects().includes("Lokso: Your master password was changed"));
  sent = [];
  jar.delete("session");
  await startSession(await me.read(), "totp");
  const asked = await auth.askPhoneReset();
  assert.ok(asked.ok);
  await settled();
  assert.deepEqual(subjects((await me.read()).email), ["Lokso: Someone asked to replace your phone"]);
  assert.deepEqual(subjects((await admin.read()).email), ["Lokso: A teammate lost their phone"]);
  for (const { text, html } of sent) {
    assert.ok(!(text + html).includes(asked.code) && !(text + html).includes(asked.code.slice(0, 9)));
  }
});

test("a broken mail service changes nothing and logs nothing private", async () => {
  const me = await person();
  const { email } = await me.read();
  for (const [index, broken] of [
    () => Response.json({ message: email }, { status: 500 }),
    () => Promise.reject(new Error(email)),
  ].entries()) {
    answer = broken;
    assert.ok((await signIn(me, me.codes[index])).ok);
  }
  process.env.APP_URL = "not a link";
  jar.clear();
  sent = [];
  assert.ok((await signIn(me, me.codes[2])).ok);
  assert.equal(sent.length, 0);
  const logged = JSON.stringify(
    (console.error as unknown as ReturnType<typeof mock.fn>).mock.calls.map((call) => call.arguments),
  );
  assert.ok(logged.includes("500"));
  assert.ok(!logged.includes(email) && !logged.includes("synthetic-key"));
});

test("without a Resend key nothing is sent", async () => {
  delete process.env.RESEND_API_KEY;
  const me = await person();
  assert.ok((await signIn(me, me.codes[0])).ok);
  assert.equal(sent.length, 0);
  assert.equal((console.error as unknown as ReturnType<typeof mock.fn>).mock.callCount(), 0);
});
