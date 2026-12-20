import assert from "node:assert/strict";
import { test } from "node:test";
import { availableLogins, matchesLogin } from "../lib/extension.ts";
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
