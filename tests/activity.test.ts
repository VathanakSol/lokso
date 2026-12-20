import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { ACTIVITY_KINDS, describe, toCsv } from "../lib/activity.ts";
import { getPreferences, setPreferences, setPreferencesOwner } from "../lib/preferences.ts";

test("the Copied filter excludes views and private link opens", () => {
  assert.deepEqual(ACTIVITY_KINDS.copied, ["password_copied", "code_copied", "key_copied"]);
  assert.deepEqual(ACTIVITY_KINDS.viewed, ["password_viewed", "key_viewed", "link_opened"]);
});

const names = { actor: "Sokha", isMe: false, subject: "Kim", item: "VPN", space: "Office" };
const known = Object.values(ACTIVITY_KINDS).flatMap((actions) => actions ?? []);

test("every action the app records has a filter and a sentence", () => {
  const files = ["app", "lib"].flatMap((folder) =>
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.endsWith("activity.ts"))
      .map((file) => readFileSync(`${folder}/${file}`, "utf8")),
  );
  const recorded = new Set(
    files.flatMap((text) =>
      [...text.matchAll(/(?:action: |record\([\w.]+, |\? |: )"([a-z]+(?:_[a-z]+)+)"/g)].map(
        (match) => match[1],
      ),
    ),
  );
  // Leaves out sign-in stages and the names of emails.
  const other = /^(?:(?:totp|recovery)_(?:setup|totp|reset)|wrong_(?:codes|passwords))$/;
  const events = [...recorded].filter((each) => !other.test(each));
  assert.ok(events.length > 15);
  assert.deepEqual(
    events.filter((action) => !known.includes(action)),
    [],
  );
  for (const action of known) assert.notEqual(describe(action, names).what, "did something");
});

test("a failed sign-in is not blamed on the account's owner", () => {
  assert.equal(describe("sign_in_failed", names).who, "Someone");
  assert.match(describe("two_step_failed", { ...names, isMe: true }).what, /as you with a wrong/);
});

test("a report cannot run formulas or break its columns", () => {
  assert.equal(toCsv([["=1+1", 'a "b", c', "ok"]]), `"'=1+1","a ""b"", c","ok"`);
  assert.equal(toCsv([["x;=cmd|A0; @b", "a-b"]]), `"x;'=cmd|A0; '@b","a-b"`);
  assert.equal(toCsv([["@x"], ["-1"]]), `"'@x"\r\n"'-1"`);
});

test("settings fall back to the safe choice", () => {
  const saved = new Map<string, string>();
  Object.assign(globalThis, {
    window: new EventTarget(),
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    },
  });
  setPreferencesOwner("dara");
  const safe = { lockMinutes: 15, clearClipboard: true };
  assert.deepEqual(getPreferences(), safe);
  setPreferences({ lockMinutes: 5 });
  setPreferences({ clearClipboard: false });
  assert.deepEqual(getPreferences(), { lockMinutes: 5, clearClipboard: false });
  setPreferencesOwner("sokha");
  assert.deepEqual(getPreferences(), safe);
  setPreferencesOwner("dara");
  for (const bad of ["not json", "null", '{"lockMinutes":99999}', '{"lockMinutes":0}']) {
    saved.set("secret-key-preferences:dara", bad);
    assert.deepEqual(getPreferences(), safe);
  }
});
