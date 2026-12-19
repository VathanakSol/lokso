import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "../db/schema.ts";
import { listDevices, revokeDevices } from "../db/session-devices.ts";
import { isId } from "../lib/input.ts";
import { accessWindow, lostAccess } from "../lib/vault-access.ts";

test("access checks detect revoked, downgraded, rotated and expired grants", () => {
  const grant = { id: "a", role: "manage", keyVersion: 1, expiresAt: new Date(2000) };
  const before = accessWindow([grant], new Date(3000), 1000);
  assert.equal(before.validFor, 1000);
  assert.equal(accessWindow([grant], new Date(1500), 1000).validFor, 500);
  assert.equal(accessWindow([grant], new Date(3000), 2000).validFor, 0);
  assert.equal(lostAccess(before, before), false);
  for (const grants of [[], [{ ...grant, role: "view" }], [{ ...grant, keyVersion: 2 }]]) {
    assert.equal(lostAccess(before, { grants, validFor: 100 }), true);
  }
});

test("session migration preserves existing logins and isolates revocation by account", async (t) => {
  const client = createClient({ url: ":memory:" });
  t.after(() => client.close());
  const db = drizzle(client, { schema });
  const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8"));
  const migrate = async (tag: string) => {
    const sql = readFileSync(`db/migrations/${tag}.sql`, "utf8");
    await client.migrate(sql.split("--> statement-breakpoint").filter((part) => part.trim()));
  };
  for (const { tag } of journal.entries.slice(0, 4)) await migrate(tag);
  for (const id of ["a", "b"]) {
    await db.insert(schema.users).values({
      id, email: id + "@example.invalid", name: id, kdfSalt: "", kdfMemory: 1,
      kdfIterations: 1, kdfParallelism: 1, authHash: "", wrappedAccountKey: "",
      recoveryAuthHash: "", recoveryWrappedAccountKey: "", publicKey: "", wrappedPrivateKey: "",
    });
  }
  const now = Date.now();
  for (const [token, user] of [["one", "a"], ["two", "a"], ["other", "b"]]) {
    await client.execute({
      sql: "INSERT INTO sessions VALUES (?, ?, 'active', 1, ?, ?)",
      args: [token, user, now + 60000, now],
    });
  }
  await migrate("0004_session_devices");
  const rows = await db.select().from(schema.sessions);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => isId(row.publicId) && row.expiresAt.getTime() === now + 60000));
  assert.equal(new Set(rows.map((row) => row.publicId)).size, 3);
  const devices = await listDevices(db, "one");
  assert.equal(devices?.length, 2);
  assert.equal(devices?.[0].current, true);
  assert.equal(devices?.[1].current, false);
  assert.ok(!("tokenHash" in devices![0]));
  assert.equal(await revokeDevices(db, "one", devices![0].id!), false);
  assert.equal(await revokeDevices(db, "one", rows.find((r) => r.userId === "b")!.publicId!), false);
  assert.equal(await revokeDevices(db, "one", devices![1].id!), true);
  assert.equal(await listDevices(db, "two"), null);
  assert.equal(await revokeDevices(db, "two", "others"), false);
  const session = { userId: "a", credentialVersion: 1, expiresAt: new Date(now + 60000) };
  await db.insert(schema.sessions).values([
    { ...session, tokenHash: "new", stage: "active", device: "Test browser" },
    { ...session, tokenHash: "pending", stage: "totp" },
    { ...session, tokenHash: "expired", stage: "active", expiresAt: new Date(0) },
    { ...session, tokenHash: "old", stage: "active", credentialVersion: 0 },
  ]);
  for (const token of ["pending", "expired", "old"]) {
    assert.equal(await listDevices(db, token), null);
    assert.equal(await revokeDevices(db, token, "others"), false);
  }
  assert.equal((await listDevices(db, "one"))?.length, 2);
  assert.equal(await revokeDevices(db, "one", "others"), true);
  assert.equal(await listDevices(db, "new"), null);
  assert.equal((await listDevices(db, "one"))?.length, 1);
  assert.equal((await listDevices(db, "other"))?.length, 1);
  assert.equal((await db.select().from(schema.auditEvents)).length, 2);
});
