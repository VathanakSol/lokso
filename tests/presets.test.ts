import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_OPTIONS } from "../lib/crypto/generator.ts";
import { changeLibrary, emptyLibrary } from "../lib/library.ts";
import { cleanPresets, describe, MOST_PRESETS, presetFrom, sameOptions } from "../lib/presets.ts";

const bank = { length: 16, capitals: true, numbers: true, symbols: false, easyToRead: false };

test("a preset keeps its settings and gets a name", () => {
  assert.equal(presetFrom("  Bank  ", bank, "p1").label, "Bank");
  assert.equal(presetFrom("", bank, "p1").label, "16 · no symbols");
  assert.equal(describe({ ...DEFAULT_OPTIONS, easyToRead: true }), "24 · easy to read");
  assert.ok(sameOptions(presetFrom("x", bank).options, bank));
});

test("a preset can never make a password shorter than 8 or longer than 64", () => {
  assert.equal(presetFrom("x", { ...bank, length: 4 }).options.length, 8);
  assert.equal(presetFrom("x", { ...bank, length: 500 }).options.length, 64);
});

test("presets read back from the browser are checked", () => {
  const [one, two] = cleanPresets([
    { id: "p1", label: 7, options: { length: "2", symbols: false, easyToRead: "yes" } },
    { id: "p2" },
    { label: "no id" },
    "junk",
  ]);
  assert.deepEqual(one.options, { length: 8, capitals: true, numbers: true, symbols: false, easyToRead: false });
  assert.equal(one.label, "8 · no symbols");
  assert.deepEqual(two.options, DEFAULT_OPTIONS);
  assert.equal(cleanPresets("junk").length, 0);
});

test("saving, replacing and deleting presets, at most 10", () => {
  let state = changeLibrary(emptyLibrary, { type: "savePreset", preset: presetFrom("A", bank, "p1") });
  state = changeLibrary(state, { type: "savePreset", preset: presetFrom("B", bank, "p1") });
  assert.deepEqual(state.presets.map((p) => p.label), ["B"]);
  state = changeLibrary(state, { type: "deletePreset", id: "p1" });
  assert.equal(state.presets.length, 0);
  for (let i = 0; i < MOST_PRESETS + 2; i++) {
    state = changeLibrary(state, { type: "savePreset", preset: presetFrom(`P${i}`, bank, `p${i}`) });
  }
  assert.equal(state.presets.length, MOST_PRESETS);
  assert.equal(state.presets[0].label, "P2");
});
