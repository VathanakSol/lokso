import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { account, auth, db, person, schema, settled } from "./server-actions.ts";

const { invites } = schema;
const email = "new@example.invalid";
type Sent = { url: string; headers: Record<string, string>; body: Record<string, string> };
let sent: Sent[] = [];
let answer: () => Response | Promise<Response>;

beforeEach(async () => {
  await db.delete(invites);
  sent = [];
  answer = () => Response.json({ id: "synthetic" });
  process.env.RESEND_API_KEY = "synthetic-key";
  process.env.EMAIL_FROM = "Lokso <lokso@example.invalid>";
  process.env.APP_URL = "https://vault.example.invalid/some/path";
  mock.method(console, "error", () => {});
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    // Using a backup code also emails its owner. See security-email.test.ts.
    if (JSON.parse(init.body as string).subject.startsWith("Lokso:")) return Response.json({});
    sent.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
    });
    return answer();
  });
});
afterEach(async () => {
  await settled(); // Before the real fetch is back.
  mock.restoreAll();
  for (const name of ["RESEND_API_KEY", "EMAIL_FROM", "APP_URL"]) delete process.env[name];
});

test("an invite is emailed with a link that works, and the admin never gets the link", async () => {
  const admin = await person(true);
  const result = await account.createInvite(email, admin.authKey, admin.codes[0]);
  assert.deepEqual(result, { ok: true, email, token: null });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.resend.com/emails");
  assert.equal(sent[0].headers.Authorization, "Bearer synthetic-key");
  assert.deepEqual(sent[0].body.to, [email]);
  const link = /https:\/\/vault\.example\.invalid\/sign-up#invite=([\w-]+)/;
  const token = link.exec(sent[0].body.text)?.[1];
  assert.ok(token);
  assert.equal(link.exec(sent[0].body.html)?.[1], token);
  assert.deepEqual(await auth.getSignUpAccess(token), { allowed: true, email });
});

test("if the email fails, its link stops working and nothing private is logged", async () => {
  const admin = await person(true);
  const failures = [
    () => Response.json({ message: email }, { status: 422 }),
    () => Promise.reject(new Error(email)),
  ];
  for (const [index, failure] of failures.entries()) {
    answer = failure;
    const result = await account.createInvite(email, admin.authKey, admin.codes[index]);
    assert.equal(result.ok, false);
    assert.equal(await db.$count(invites), 0);
  }
  const logged = JSON.stringify(
    (console.error as unknown as ReturnType<typeof mock.fn>).mock.calls.map((call) => call.arguments),
  );
  assert.ok(logged.includes("422"));
  assert.ok(!logged.includes(email) && !logged.includes("synthetic-key") && !logged.includes("#invite"));
});

test("wrong settings are reported before a code is used, and nothing is sent", async () => {
  const admin = await person(true);
  for (const address of ["", "not a link", "http://vault.example.invalid"]) {
    process.env.APP_URL = address;
    assert.equal((await account.createInvite(email, admin.authKey, admin.codes[0])).ok, false);
  }
  process.env.APP_URL = "https://vault.example.invalid";
  for (const from of ["", "Lokso <example.invalid>", "Lokso", '"Lokso <lokso@example.invalid>"']) {
    process.env.EMAIL_FROM = from;
    assert.equal((await account.createInvite(email, admin.authKey, admin.codes[0])).ok, false);
  }
  assert.equal(await admin.codesLeft(), 8);
  assert.equal(sent.length, 0);
  assert.equal(await db.$count(invites), 0);
  process.env.EMAIL_FROM = "lokso@example.invalid";
  assert.equal((await account.createInvite(email, admin.authKey, admin.codes[0])).ok, true);
});

test("a localhost link is refused in production", async () => {
  const env = process.env as Record<string, string | undefined>;
  const before = env.NODE_ENV;
  const admin = await person(true);
  env.APP_URL = "http://localhost:3000";
  try {
    env.NODE_ENV = "production";
    assert.equal((await account.createInvite(email, admin.authKey, admin.codes[0])).ok, false);
  } finally {
    if (before === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = before;
  }
  assert.equal(sent.length, 0);
  assert.equal((await account.createInvite(email, admin.authKey, admin.codes[0])).ok, true);
});

test("an address that hides another one is refused", async () => {
  const admin = await person(true);
  for (const address of ["x<new@example.invalid>", "a@example.invalid,b@example.invalid"]) {
    assert.equal((await account.createInvite(address, admin.authKey, admin.codes[0])).ok, false);
  }
  assert.equal(sent.length, 0);
  assert.equal(await admin.codesLeft(), 8);
});

test("nobody but an admin who confirmed can send an email", async () => {
  const member = await person();
  assert.equal((await account.createInvite(email, member.authKey, member.codes[0])).ok, false);
  const admin = await person(true);
  assert.equal((await account.createInvite(email, admin.authKey, "AAAAA-AAAAA")).ok, false);
  assert.equal(sent.length, 0);
});

test("without a Resend key the admin gets the link to send", async () => {
  delete process.env.RESEND_API_KEY;
  const admin = await person(true);
  const result = await account.createInvite(email, admin.authKey, admin.codes[0]);
  assert.ok(result.ok && result.token);
  assert.equal(sent.length, 0);
});
