import assert from "node:assert/strict";
import { test } from "node:test";
import { websiteLink } from "../components/vault/display.ts";
import { loginCode, parseLoginCodeKey } from "../lib/crypto/login-code.ts";

const KEY = "GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ";

test("login codes match the RFC 6238 test values", async () => {
  const key = parseLoginCodeKey(KEY);
  assert.ok(key);
  assert.equal(await loginCode(key, 59_000), "287082");
  assert.equal(await loginCode(key, 1_111_111_109_000), "081804");
  const link = parseLoginCodeKey(
    `otpauth://totp/A:b?secret=${KEY.replaceAll(" ", "")}&digits=8&period=30`,
  );
  assert.ok(link);
  assert.equal(await loginCode(link, 59_000), "94287082");
});

test("unusable setup keys are refused", () => {
  for (const bad of ["", "123456", "not a key!", "otpauth://hotp/A?secret=GEZDGNBVGY3TQOJQ"]) {
    assert.equal(parseLoginCodeKey(bad), null);
  }
  assert.equal(
    parseLoginCodeKey("otpauth://totp/A?secret=GEZDGNBVGY3TQOJQ&algorithm=SHA256"),
    null,
  );
});

test("only web links can be opened", () => {
  assert.equal(websiteLink("vpn.example.com"), "https://vpn.example.com/");
  assert.equal(websiteLink("http://10.0.0.1:8080/x"), "http://10.0.0.1:8080/x");
  for (const bad of [
    "javascript:alert(1)",
    "javascript://%0aalert(1)",
    "data:text/html,x",
    "",
    "a b",
  ]) {
    assert.equal(websiteLink(bad), null);
  }
});
