import assert from "node:assert/strict";
import test from "node:test";
import { addressWithoutSecrets, duplicateOf } from "../lib/duplicate.ts";
import type { ItemData } from "../lib/items.ts";

const server: ItemData = {
  type: "server",
  name: "Build box",
  address: "build.example.test",
  username: "deploy",
  secret: "synthetic-password-1",
  notes: "synthetic note",
  environment: "Production",
  tags: "ci, linux",
  totpKey: "JBSWY3DPEHPK3PXP",
  details: { port: "2222", sshKey: "synthetic-key", sshPassphrase: "synthetic-phrase", codes: "1111" },
  customFields: [{ label: "Region", value: "synthetic-value" }],
  secretChangedAt: 1,
  versions: [{ secret: "synthetic-old", changedAt: 0 }],
};

test("a copy keeps where and how to connect", () => {
  const copy = duplicateOf(server);
  assert.equal(copy.name, "Build box (copy)");
  assert.equal(copy.address, server.address);
  assert.equal(copy.username, server.username);
  assert.equal(copy.environment, "Production");
  assert.equal(copy.tags, "ci, linux");
  assert.deepEqual(copy.details, { port: "2222" });
  assert.deepEqual(copy.customFields, [{ label: "Region", value: "" }]);
});

test("a copy never carries a secret from the original", () => {
  const text = JSON.stringify(duplicateOf(server));
  for (const secret of ["synthetic-password-1", "synthetic-note", "JBSWY3DPEHPK3PXP", "synthetic-key",
    "synthetic-phrase", "1111", "synthetic-value", "synthetic-old"]) {
    assert.ok(!text.includes(secret), `copied ${secret}`);
  }
});

test("an item from before tags and details existed can be copied", () => {
  const { tags, details, customFields, environment, ...old } = server;
  void [tags, details, customFields, environment];
  const copy = duplicateOf(old);
  assert.equal(copy.tags, "");
  assert.deepEqual(copy.details, {});
  assert.deepEqual(copy.customFields, []);
});

test("a copied address loses any secret it carried", () => {
  const cases: [string, string][] = [
    ["https://app.example.test/login", "https://app.example.test/login"],
    ["https://app.example.test", "https://app.example.test"],
    ["https://user:synthetic-token@app.example.test/x", "https://app.example.test/x"],
    ["https://app.example.test/?api_key=synthetic-key", "https://app.example.test"],
    ["https://app.example.test/cb#access_token=synthetic", "https://app.example.test/cb"],
    ["postgres://app:synthetic-pw@db.example.test:5432/orders", "postgres://db.example.test:5432/orders"],
    ["admin:synthetic-pw@build.example.test", "build.example.test"],
    ["deploy@build.example.test", "deploy@build.example.test"],
    ["build.example.test:2222", "build.example.test:2222"],
    ["10.0.0.5?key=synthetic", "10.0.0.5"],
    ["", ""],
  ];
  for (const [address, expected] of cases) assert.equal(addressWithoutSecrets(address), expected, address);
  assert.equal(duplicateOf({ ...server, address: "https://u:synthetic-pw@h.example.test" }).address,
    "https://h.example.test");
});
