import assert from "node:assert/strict";
import { test } from "node:test";
import { changeLibrary, emptyLibrary, inOrder, tagsOf } from "../lib/library.ts";
import { searchItems } from "../components/vault/display.ts";
import type { Item } from "../lib/crypto/vault.ts";

test("tags ignore blank entries and duplicate casing", () => {
  assert.deepEqual(tagsOf(" Alpha, , beta ,alpha, BETA"), ["Alpha", "beta"]);
  assert.deepEqual(tagsOf(), []);
});

test("search combines words from tags and spaces and skips private fields", () => {
  const items = [{ name: "Example", spaceId: "s", tags: "Finance,Team", notes: "hidden" }] as Item[];
  const spaces = new Map([["s", "Engineering"]]);
  assert.equal(searchItems(items, spaces, "finance eng").length, 1);
  assert.equal(searchItems(items, spaces, "hidden").length, 0);
});

test("favorites toggle independently of recents and layout", () => {
  const star = { type: "favorite", id: "a" } as const;
  const saved = changeLibrary(emptyLibrary, star);
  assert.deepEqual(saved.favorites, ["a"]);
  const list = changeLibrary(saved, { type: "layout", list: true });
  assert.deepEqual(changeLibrary(list, star), { ...emptyLibrary, list: true });
});

test("recent items are unique, bounded and restricted to currently accessible items", () => {
  let state = emptyLibrary;
  for (let i = 0; i < 40; i++) state = changeLibrary(state, { type: "access", id: String(i) });
  state = changeLibrary(state, { type: "access", id: "11" });
  assert.equal(state.recent.length, 30);
  assert.equal(new Set(state.recent).size, 30);
  assert.deepEqual(inOrder([{ id: "39" }, { id: "11" }, { id: "0" }], state.recent),
    [{ id: "11" }, { id: "39" }]);
});
