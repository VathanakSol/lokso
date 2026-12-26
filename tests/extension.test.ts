import assert from "node:assert/strict";
import { test } from "node:test";
import { availableLogins, matchesLogin, openSpaces, readCapture } from "../lib/extension.ts";
import type { SealedVault, VaultContents } from "../lib/crypto/vault.ts";

const origin = "https://team.example";
test("extension restricts logins to the exact HTTPS origin", () => {
  for (const address of ["team.example", origin + "/login", "https://TEAM.example:443"]) {
    assert.ok(matchesLogin({ address, type: "login" }, origin));
  }
  for (const address of ["", "http://team.example", "team.example:8443", "team.example.evil.test",
    "other.team.example", "https://other.example@team.example", "https://team.example@other.example"]) {
    assert.equal(matchesLogin({ address, type: "login" }, origin), false);
  }
  assert.equal(matchesLogin({ address: origin, type: "api-key" }, origin), false);
  assert.equal(matchesLogin({ address: origin, type: "server" }, origin), false);
});

test("extension excludes deleted, revoked, edited and rekeyed items", () => {
  const item = { id: "i", spaceId: "s", updatedAt: 1, type: "login", address: origin };
  const contents = { items: [item], spaces: [{ id: "s", keyVersion: 1 }] } as VaultContents;
  const row = { id: "i", spaceId: "s", updatedAt: 1, keyVersion: 1 };
  const matches = (items: typeof row[]) => availableLogins(contents, { items } as SealedVault, origin);
  assert.equal(matches([row]).length, 1);
  assert.equal(matches([]).length, 0);
  for (const change of [{ spaceId: "other" }, { updatedAt: 2 }, { keyVersion: 2 }]) {
    assert.equal(matches([{ ...row, ...change }]).length, 0);
  }
});

test("the extension can save only to spaces that are still open for adding", () => {
  const spaces = (role: string, keyVersion = 1) => [{ id: "s", role, keyVersion }];
  const open = (had: object[], now: object[]) =>
    openSpaces({ spaces: had } as VaultContents, { spaces: now } as SealedVault).length;
  assert.equal(open(spaces("edit"), spaces("edit")), 1);
  assert.equal(open(spaces("manage"), spaces("manage")), 1);
  assert.equal(open(spaces("view"), spaces("view")), 0);
  assert.equal(open(spaces("edit"), spaces("view")), 0);
  assert.equal(open(spaces("edit"), spaces("edit", 2)), 0);
  assert.equal(open(spaces("edit"), []), 0);
});

test("a login typed on a website is checked before it is saved", () => {
  const typed = { username: "dara", password: "sample" };
  assert.deepEqual(readCapture({ ...typed, name: " Team ", spaceId: "s", extra: 1 }), { ...typed, name: "Team", spaceId: "s" });
  assert.deepEqual(readCapture({ ...typed, id: "i" }), { ...typed, id: "i" });
  for (const bad of [null, "x", typed, { ...typed, name: " ", spaceId: "s" }, { ...typed, password: "", id: "i" },
    { ...typed, password: "x".repeat(4001), id: "i" }, { ...typed, username: 1, id: "i" },
    { ...typed, name: "x".repeat(101), spaceId: "s" }]) {
    assert.equal(readCapture(bad), null);
  }
});

test("a login saved with a template keeps the site, username and password that were typed", async () => {
  const { loginFromCapture, templateChoices } = await import("../lib/extension.ts");
  const { templateFrom } = await import("../lib/templates.ts");
  const template = templateFrom({
    type: "login", name: "Work SSO", address: "https://elsewhere.example.test", username: "someone",
    secret: "synthetic-old", notes: "synthetic-note", environment: "Production", tags: "sso, work",
    details: { accountId: "acme" }, customFields: [{ label: "Team", value: "synthetic-value" }],
    secretChangedAt: 0,
  }, "SSO", "t1");
  const capture = { username: "me@example.test", password: "synthetic-typed", name: "Example" };
  const login = loginFromCapture(capture, "https://app.example.test", template, 5);
  assert.equal(login.address, "https://app.example.test");
  assert.equal(login.username, "me@example.test");
  assert.equal(login.secret, "synthetic-typed");
  assert.equal(login.notes, "");
  assert.equal(login.tags, "sso, work");
  assert.equal(login.environment, "Production");
  assert.deepEqual(login.details, { accountId: "acme" });
  assert.deepEqual(login.customFields, [{ label: "Team", value: "" }]);
  for (const secret of ["synthetic-old", "synthetic-note", "synthetic-value"]) {
    assert.ok(!JSON.stringify(login).includes(secret));
  }

  const plain = loginFromCapture(capture, "https://app.example.test", undefined, 5);
  assert.equal(plain.tags, undefined);
  const server = { ...template, type: "server" as const };
  assert.equal(loginFromCapture(capture, "https://app.example.test", server, 5).tags, undefined);
  assert.deepEqual(templateChoices([template, server]), [{ id: "t1", label: "SSO" }]);
});

test("a save can name a template, and a bad one is ignored", async () => {
  const { readCapture } = await import("../lib/extension.ts");
  const base = { username: "u", password: "p", name: "Site", spaceId: "s1" };
  assert.deepEqual(readCapture({ ...base, templateId: "t1" }), { ...base, templateId: "t1" });
  assert.deepEqual(readCapture({ ...base, templateId: 7 }), base);
  assert.deepEqual(readCapture({ ...base, templateId: "x".repeat(65) }), base);
  assert.deepEqual(readCapture({ ...base, id: "i1", templateId: "t1" }), { username: "u", password: "p", id: "i1" });
});
