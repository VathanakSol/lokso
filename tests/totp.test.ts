import assert from "node:assert/strict";
import { test } from "node:test";
import { matchTotp, toBase32, totpCode } from "../lib/auth/totp.ts";

const secret = Buffer.from("12345678901234567890");

test("matches the RFC 6238 test values", () => {
  assert.equal(totpCode(secret, Math.floor(59 / 30)), "287082");
  assert.equal(totpCode(secret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(totpCode(secret, Math.floor(20000000000 / 30)), "353130");
  assert.equal(toBase32(secret), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
});

test("allows one step of drift and no more", () => {
  const now = 1_111_111_109_000;
  const step = Math.floor(now / 30_000);
  assert.equal(matchTotp(secret, totpCode(secret, step - 1), now), step - 1);
  assert.equal(matchTotp(secret, totpCode(secret, step - 2), now), null);
  assert.equal(matchTotp(secret, "12345", now), null);
});
