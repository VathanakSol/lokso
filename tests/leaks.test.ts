import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { findLeaks } from "../lib/leaks.ts";

const hash = (text: string) => createHash("sha1").update(text).digest("hex").toUpperCase();
const login = (secret: string) => ({ type: "login" as const, secret });
const never = new AbortController().signal;

/** Stands in for the service. `rows` are added to every answer. */
function service(known: Record<string, number>, rows: string[] = [`${"0".repeat(35)}:0`]) {
  const sent: { url: string; init?: RequestInit }[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    sent.push({ url, init });
    const found = Object.entries(known)
      .filter(([text]) => hash(text).startsWith(url.slice(-5)))
      .map(([text, count]) => `${hash(text).slice(5)}:${count}`);
    return new Response([...rows, ...found].join("\r\n"));
  }) as typeof fetch;
  return { get, sent };
}

test("leaked passwords are found, and filler rows do not count", async () => {
  const { get } = service({ password: 52, "not leaked": 0 });
  const items = ["password", "not leaked", "unknown"].map(login);
  assert.deepEqual([...(await findLeaks(items, never, get))], [["password", 52]]);
});

test("only five characters of a hash leave the browser, once for each password", async () => {
  const { get, sent } = service({});
  await findLeaks(
    [login("password"), login("password"), login(""), { type: "api-key", secret: "key" }],
    never,
    get,
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.pwnedpasswords.com/range/5BAA6");
  assert.deepEqual(sent[0].init?.headers, { "Add-Padding": "true" });
  assert.equal(sent[0].init?.body, undefined);
  assert.equal(sent[0].init?.credentials, "omit");
});

test("an unfinished check fails instead of looking clean", async () => {
  const items = Array.from({ length: 12 }, (_, index) => login(`secret ${index}`));
  const busy = (async () => new Response("", { status: 429 })) as typeof fetch;
  await assert.rejects(findLeaks(items, never, busy));
  await assert.rejects(findLeaks(items, never, service({}, ["<html>Sign in to Wi-Fi</html>"]).get));
  await assert.rejects(findLeaks(items, never, service({}, []).get));
  const { get, sent } = service({});
  await assert.rejects(findLeaks(items, AbortSignal.abort(), get));
  assert.equal(sent.length, 0);
});
