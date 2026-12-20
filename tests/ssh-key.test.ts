import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBackup, openBackup } from "../lib/crypto/backup.ts";
import { readItem, type Item } from "../lib/crypto/vault.ts";
import { checkHealth } from "../lib/password-health.ts";
import { canSignIn, cleanSshKey, MAX_SSH_KEY, sshKeyProblem } from "../lib/ssh-key.ts";
import { versionUpdate } from "../lib/versions.ts";

// Not real keys: only the first and last lines matter here.
const pem = (kind: string) => `-----BEGIN ${kind}-----\nc3ludGhldGlj\n-----END ${kind}-----`;
const key = cleanSshKey(pem("OPENSSH PRIVATE KEY"));
const server: Item = {
  id: crypto.randomUUID(), spaceId: crypto.randomUUID(), updatedAt: 1, lastUsedAt: 1,
  type: "server", name: "Sample server", address: "192.0.2.1", username: "root", secret: "",
  notes: "", secretChangedAt: 1, details: { sshKey: key, sshPassphrase: "sample" },
};

test("private keys in common formats are accepted", () => {
  for (const kind of ["OPENSSH PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY", "PRIVATE KEY", "ENCRYPTED PRIVATE KEY"]) {
    assert.equal(sshKeyProblem(pem(kind)), null, kind);
  }
  assert.equal(sshKeyProblem(`\r\n  ${pem("PRIVATE KEY").replaceAll("\n", "\r\n")}\r\n`), null);
  assert.equal(sshKeyProblem("PuTTY-User-Key-File-3: ssh-ed25519\nPrivate-MAC: abc123"), null);
});

test("public keys, cut-off keys and other text are refused", () => {
  for (const text of ["ssh-ed25519 AAAA me@example", "ecdsa-sha2-nistp256 AAAA", pem("PUBLIC KEY"),
    "---- BEGIN SSH2 PUBLIC KEY ----\nAAAA"]) {
    assert.match(sshKeyProblem(text)!, /public key/, text);
  }
  assert.match(sshKeyProblem(pem("OPENSSH PRIVATE KEY").slice(0, -5))!, /missing/);
  assert.match(sshKeyProblem("PuTTY-User-Key-File-3: ssh-ed25519")!, /missing/);
  for (const text of ["", "hello", pem("CERTIFICATE")]) assert.match(sshKeyProblem(text)!, /doesn’t look/);
  assert.match(sshKeyProblem("x".repeat(MAX_SSH_KEY))!, /too long/);
});

test("a key is saved with plain line breaks and one at the end", () => {
  assert.equal(cleanSshKey(` ${pem("PRIVATE KEY").replaceAll("\n", "\r\n")}\r\n\r\n`), `${pem("PRIVATE KEY")}\n`);
  assert.equal(cleanSshKey(" \n "), "");
});

test("a server with only a key is complete, and can be read and backed up", async () => {
  assert.ok(canSignIn(server));
  assert.ok(!canSignIn({ secret: "", details: {} }));
  assert.equal(readItem(JSON.stringify(server)).details?.sshKey, key);
  assert.throws(() => readItem(JSON.stringify({ ...server, type: "login" })));
  const password = crypto.randomUUID();
  const file = await makeBackup("Sample", [server], password);
  assert.deepEqual((await openBackup(file, password)).items[0].details, server.details);
  // A teammate can save an entry with nothing to sign in with. It must not spoil the backup.
  const odd = await makeBackup("Sample", [{ ...server, details: {} }, server], password);
  assert.equal((await openBackup(odd, password)).items.length, 2);
});

test("a missing password is neither weak nor kept as an old version", () => {
  const health = checkHealth([server, { ...server, id: "b" }], () => 0, 1e15);
  assert.equal(health.affected, 0);
  assert.equal(health.checked, 0);
  const added = versionUpdate(server, "new", 5);
  assert.deepEqual(added, { secretChangedAt: 5, versions: undefined });
  const removed = { ...server, secret: "", ...versionUpdate({ ...server, secret: "old" }, "", 6) };
  assert.deepEqual(removed.versions, [{ secret: "old", changedAt: 1 }]);
  readItem(JSON.stringify(removed));
});
