import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_OPTIONS, generatePassword } from "../lib/crypto/generator.ts";
import { createAccountKeys } from "../lib/crypto/keys.ts";
import { openVault, type SealedVault, sealItem, sealNewSpace } from "../lib/crypto/vault.ts";
import { checkHealth, loadAssessment, loadRater } from "../lib/password-health.ts";

const item = {
  type: "login" as const,
  name: "VPN gateway",
  address: "vpn.example.com",
  username: "vpn-admin",
  secret: "a secret worth keeping",
  notes: "",
  secretChangedAt: Date.now(),
};

const { accountKey, upload } = await createAccountKeys("correct horse battery staple");
const empty: SealedVault = {
  userId: upload.userId,
  wrappedPrivateKey: upload.wrappedPrivateKey,
  contacts: [],
  senders: [],
  spaces: [],
  keys: [],
  items: [],
};
const { space, upload: spaceUpload } = await sealNewSpace("Production", accountKey, upload.userId);
const sealedItem = await sealItem(item, space);
const full: SealedVault = {
  ...empty,
  spaces: [
    {
      id: space.id,
      encryptedName: spaceUpload.encryptedName,
      keyVersion: 1,
      role: "manage",
      memberCount: 1,
      needsNewKey: false,
    },
  ],
  keys: [{ spaceId: space.id, keyVersion: 1, senderId: null, wrappedKey: spaceUpload.wrappedKey }],
  items: [{ ...sealedItem, updatedAt: 1, lastUsedAt: null }],
};

test("a saved space and item open again unchanged", async () => {
  const vault = await openVault(full, accountKey);
  assert.equal(vault.spaces[0].name, "Production");
  assert.equal(vault.items[0].secret, item.secret);
  assert.equal(vault.unreadable, 0);
});

test("a saved server opens again with its address and password", async () => {
  const server = { ...item, type: "server" as const, address: "192.0.2.10", username: "root" };
  const sealed = await sealItem(server, space);
  assert.ok(!JSON.stringify(sealed).includes(server.address));
  const vault = await openVault(
    { ...full, items: [{ ...sealed, updatedAt: 1, lastUsedAt: null }] },
    accountKey,
  );
  const [saved] = vault.items;
  assert.deepEqual(
    [saved.type, saved.address, saved.username, saved.secret],
    ["server", server.address, server.username, server.secret],
  );
});

test("nothing readable is sent to the server", () => {
  const sent = JSON.stringify([spaceUpload, sealedItem]);
  for (const text of ["Production", item.name, item.username, item.address, item.secret]) {
    assert.ok(!sent.includes(text));
  }
});

test("an item the server swapped for another is reported, not shown", async () => {
  const moved = { ...full.items[0], id: crypto.randomUUID() };
  const vault = await openVault({ ...full, items: [moved, full.items[0]] }, accountKey);
  assert.equal(vault.items.length, 1);
  assert.equal(vault.unreadable, 1);
});

test("another user cannot open the space", async () => {
  const other = await createAccountKeys("a completely different password");
  const vault = await openVault({ ...full, userId: other.upload.userId, wrappedPrivateKey: other.upload.wrappedPrivateKey }, other.accountKey);
  assert.equal(vault.items.length + vault.spaces.length, 0);
});

test("a space planted by someone without the account key is refused", async () => {
  const attacker = await createAccountKeys("the server's own password");
  const planted = await sealNewSpace("Personal", attacker.accountKey, upload.userId);
  const spaces = [
    { ...full.spaces[0], id: planted.space.id, encryptedName: planted.upload.encryptedName },
  ];
  const keys = [
    { spaceId: planted.space.id, keyVersion: 1, senderId: null, wrappedKey: planted.upload.wrappedKey },
  ];
  const vault = await openVault({ ...empty, spaces, keys }, accountKey);
  assert.equal(vault.spaces.length, 0);
  assert.equal(vault.unreadable, 1);
});

test("generated passwords follow the options", () => {
  for (let i = 0; i < 200; i++) {
    const full = generatePassword({ ...DEFAULT_OPTIONS, length: 8 });
    assert.equal(full.length, 8);
    for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/]) assert.match(full, kind);
    const plain = generatePassword({
      length: 16,
      capitals: false,
      numbers: true,
      symbols: false,
      easyToRead: true,
    });
    assert.match(plain, /^[a-km-np-z2-9]{16}$/);
  }
});

test("password estimates keep the existing score and return readable time", async () => {
  const assess = await loadAssessment();
  const rate = await loadRater();
  const sample = "example";
  assert.equal(assess(sample).score, rate(sample));
  assert.match(assess(sample).estimate, /second|minute|hour|day|month|year|centuries/);
  assert.deepEqual(assess("x".repeat(101)), assess("x".repeat(100)));
});

test("health finds weak, reused and old passwords", async () => {
  const make = (name: string, secret: string, age = 0) => ({
    ...item,
    id: name,
    spaceId: "s",
    updatedAt: 0,
    lastUsedAt: 0,
    name,
    secret,
    secretChangedAt: Date.now() - age,
  });
  const strong = () => generatePassword(DEFAULT_OPTIONS);
  const shared = strong();
  const health = checkHealth(
    [
      make("weak", "password1234"),
      make("a", shared),
      make("b", shared),
      make("old", strong(), 91 * 24 * 60 * 60_000),
      make("good", strong()),
    ],
    await loadRater(),
  );
  const names = (list: { name: string }[]) => list.map(({ name }) => name).join();
  assert.equal(names(health.weak), "weak");
  assert.equal(names(health.reused), "a,b");
  assert.equal(names(health.old), "old");
  assert.equal(names(health.strong), "good");
  assert.equal(health.affected, 4);
  const overlap = checkHealth([make("a", "same"), make("b", "same")], () => 0);
  assert.equal(overlap.affected, 2);
  assert.equal(health.score, Math.round((0 + 40 + 40 + 80 + 100) / 5));
});

test("tags stay in the encrypted item and malformed tags do not reach search", async () => {
  const tags = "Alpha,Beta";
  const good = await sealItem({ ...item, tags }, space);
  const bad = await sealItem({ ...item, tags: [] as unknown as string }, space);
  assert.ok(!JSON.stringify(good).includes(tags));
  const items = [good, bad].map(row => ({ ...row, updatedAt: 1, lastUsedAt: null }));
  const opened = await openVault({ ...full, items }, accountKey);
  assert.equal(opened.unreadable, 1);
  assert.equal(opened.items[0].tags, tags);
});

test("environment and typed fields round trip inside encrypted items only", async () => {
  const details = { accountId: "sample-account-id", recoveryEmail: "sample@example.test" };
  const customFields = [{ label: "Ticket number", value: "example-number" }];
  const good = await sealItem({ ...item, environment: "Staging", details, customFields }, space);
  const bad = await sealItem({ ...item, details: { port: "0" } }, space);
  const invalid = await sealItem({ ...item, environment: "invalid" as never }, space);
  for (const value of ["Staging", ...Object.values(details), customFields[0].label, customFields[0].value]) {
    assert.ok(!JSON.stringify(good).includes(value));
  }
  const items = [good, bad, invalid].map(row => ({ ...row, updatedAt: 1, lastUsedAt: null }));
  const opened = await openVault({ ...full, items }, accountKey);
  assert.equal(opened.unreadable, 2);
  assert.equal(opened.items[0].environment, "Staging");
  assert.deepEqual(opened.items[0].details, details);
  assert.deepEqual(opened.items[0].customFields, customFields);
});

test("health counts overlapping findings once and excludes entries without passwords", () => {
  const entries = ["a", "b", "c", "d"].map((id, index) => ({
    ...item, id, spaceId: "s", updatedAt: 0, lastUsedAt: 0,
    secret: ["same", "same", "unique", ""][index],
    secretChangedAt: index === 0 ? 0 : Date.now(),
  }));
  const health = checkHealth(entries, value => value === "same" ? 0 : 4);
  assert.equal(health.checked, 3);
  assert.equal(health.affected, 2);
  assert.equal(health.weak.length, 2);
  assert.equal(health.reused.length, 2);
  assert.equal(health.old.length, 1);
  assert.deepEqual(health.strong.map(entry => entry.id), ["c"]);
});
