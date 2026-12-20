import assert from "node:assert/strict";
import { test } from "node:test";
import { sharingTab } from "../lib/sharing-tab.ts";

test("only a manager following a matching password shortcut starts on private links", () => {
  const items = [{ id: "sample" }];
  assert.equal(sharingTab("manage", items, "sample"), "links");
  assert.equal(sharingTab("manage", items, null), "people");
  assert.equal(sharingTab("manage", items, "elsewhere"), "people");
  assert.equal(sharingTab("edit", items, "sample"), null);
  assert.equal(sharingTab("view", items, "sample"), null);
});
