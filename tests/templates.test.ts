import assert from "node:assert/strict";
import { test } from "node:test";
import type { ItemData } from "../lib/items.ts";
import { changeLibrary, emptyLibrary, readLibrary } from "../lib/library.ts";
import { cleanTemplates, draftFrom, MOST_TEMPLATES, templateFrom } from "../lib/templates.ts";

const database: ItemData = {
  type: "database",
  name: "Orders DB",
  address: "db.example.test",
  username: "app",
  secret: "synthetic-password-1",
  notes: "synthetic-note",
  environment: "Staging",
  tags: "db, orders",
  totpKey: "JBSWY3DPEHPK3PXP",
  details: { port: "5432", engine: "postgres", sshKey: "synthetic-key" },
  customFields: [{ label: "Replica", value: "synthetic-value" }],
  secretChangedAt: 1,
  versions: [{ secret: "synthetic-old", changedAt: 0 }],
};
const SECRETS = ["synthetic-password-1", "synthetic-note", "JBSWY3DPEHPK3PXP", "synthetic-key",
  "synthetic-value", "synthetic-old"];

test("a template keeps the shape of an item and none of its secrets", () => {
  const template = templateFrom(database, "  Postgres  ", "t1");
  assert.equal(template.label, "Postgres");
  assert.equal(template.type, "database");
  assert.deepEqual(template.details, { port: "5432", engine: "postgres" });
  assert.deepEqual(template.fieldLabels, ["Replica"]);
  const text = JSON.stringify(template);
  for (const secret of SECRETS) assert.ok(!text.includes(secret), `kept ${secret}`);
});

test("a template starts a draft with empty secrets", () => {
  const draft = draftFrom(templateFrom(database, "", "t1"));
  assert.equal(draft.secret, "");
  assert.equal(draft.totpKey, "");
  assert.equal(draft.notes, "");
  assert.equal(draft.name, "Orders DB");
  assert.deepEqual(draft.customFields, [{ label: "Replica", value: "" }]);
});

test("templates read back from the browser cannot bring a secret in", () => {
  const [template] = cleanTemplates([
    { id: "t1", type: "database", label: "x", details: { sshKey: "synthetic-key", port: "1" },
      environment: "Nowhere", fieldLabels: ["A", 3] },
    { id: "t2", type: "not-a-type" },
    "junk",
  ]);
  assert.deepEqual(template.details, { port: "1" });
  assert.equal(template.environment, "");
  assert.deepEqual(template.fieldLabels, ["A"]);
  assert.equal(cleanTemplates("junk").length, 0);
});

test("saving, replacing and deleting templates", () => {
  const first = templateFrom(database, "One", "t1");
  let state = changeLibrary(emptyLibrary, { type: "saveTemplate", template: first });
  state = changeLibrary(state, { type: "saveTemplate", template: { ...first, label: "Renamed" } });
  assert.equal(state.templates.length, 1);
  assert.equal(state.templates[0].label, "Renamed");
  state = changeLibrary(state, { type: "deleteTemplate", id: "t1" });
  assert.equal(state.templates.length, 0);
});

test("at most 20 templates are kept, newest first", () => {
  let state = emptyLibrary;
  for (let i = 0; i < MOST_TEMPLATES + 3; i++) {
    state = changeLibrary(state, { type: "saveTemplate", template: templateFrom(database, `T${i}`, `t${i}`) });
  }
  assert.equal(state.templates.length, MOST_TEMPLATES);
  assert.equal(state.templates[0].label, `T${MOST_TEMPLATES + 2}`);
});

test("a library saved before templates still opens", () => {
  const old = readLibrary({ favorites: ["a"], recent: ["b"], list: true });
  assert.deepEqual(old, { favorites: ["a"], recent: ["b"], list: true, templates: [], presets: [] });
});

test("favorites and recent read back keep only ids", () => {
  const library = readLibrary({ favorites: ["a", 3, null, "b"], recent: "junk" } as never);
  assert.deepEqual(library.favorites, ["a", "b"]);
  assert.deepEqual(library.recent, []);
});

test("a template never keeps a secret in its address", () => {
  const template = templateFrom({ ...database, address: "postgres://app:synthetic-pw@db.example.test/x" }, "");
  assert.equal(template.address, "postgres://db.example.test/x");
  assert.equal(cleanTemplates([{ id: "t", type: "login", address: "https://x.test/?token=synthetic" }])[0].address,
    "https://x.test");
});
