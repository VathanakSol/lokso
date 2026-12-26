import assert from "node:assert/strict";
import { test } from "node:test";
import { changeLibrary, emptyLibrary, homeList, inOrder, tagsOf } from "../lib/library.ts";
import { confirmsSpaceDeletion, searchItems } from "../components/vault/display.ts";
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

test("home previews available recents and never fills empty favorites with other items", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ id: String(i) }));
  const state = { ...emptyLibrary, recent: ["gone"], favorites: ["gone"] };
  assert.deepEqual(homeList(items, state, false).items, items.slice(0, 6));
  assert.deepEqual(homeList(items, state, true), { items: [], total: 0, label: "Favorites" });
  state.recent.push("5");
  state.favorites.push("7", "1");
  assert.deepEqual(homeList(items, state, false), { items: [items[5]], total: 8, label: "Recently accessed" });
  assert.deepEqual(homeList(items, state, true).items, [items[7], items[1]]);
});

test("space deletion requires a nonblank, case-sensitive name match", () => {
  assert.equal(confirmsSpaceDeletion("Demo", ""), false);
  assert.equal(confirmsSpaceDeletion(" ", " "), false);
  assert.equal(confirmsSpaceDeletion("Demo", "Dem"), false);
  assert.equal(confirmsSpaceDeletion("Demo", "demo"), false);
  assert.equal(confirmsSpaceDeletion("Demo", " Demo "), true);
});
