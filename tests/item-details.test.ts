import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionUri, detailProblem, sshCommand, wifiPayload } from "../lib/item-details.ts";
import type { ItemData } from "../lib/items.ts";
import { searchItems } from "../components/vault/display.ts";

const sample: ItemData = {
  type: "database", name: "Example", address: "db.example.test",
  username: "a@b", secret: "a:/?#", notes: "", secretChangedAt: 1,
  details: { database: "two words", port: "5432", engine: "PostgreSQL", tls: "Required" },
};

test("type-specific values are optional and cannot cross item types", () => {
  assert.equal(detailProblem({ type: "login" }), null);
  assert.equal(detailProblem({ type: "server", details: { port: "65535", protocol: "SSH" } }), null);
  for (const port of ["0", "65536", "1.5", "1e2"]) {
    assert.ok(detailProblem({ type: "server", details: { port } }));
  }
  assert.ok(detailProblem({ type: "login", details: { sshKey: "invalid" } }));
  assert.ok(detailProblem({ type: "api-key", details: { expires: "2027-02-29" } }));
  assert.equal(detailProblem({ type: "api-key", details: { expires: "2028-02-29" } }), null);
  assert.ok(detailProblem({ type: "wifi", details: { security: "invalid" } }));
});

test("connection strings escape URI components and reject embedded host options", () => {
  const uri = connectionUri(sample);
  assert.ok(uri === "postgresql://a%40b:a%3A%2F%3F%23@db.example.test:5432/two%20words?sslmode=require");
  assert.equal(connectionUri({ ...sample, address: "example.test?foo=bar" }), null);
  assert.equal(connectionUri({ ...sample, details: {} }), null);
  assert.ok(connectionUri({ ...sample, details: { ...sample.details, engine: "MySQL" } })?.endsWith("?ssl-mode=REQUIRED"));
});

test("the SSH command is only made from values that are safe to paste in a terminal", () => {
  const server: ItemData = { ...sample, type: "server", address: "192.0.2.10", username: "deploy",
    details: { port: "22", protocol: "SSH" } };
  assert.equal(sshCommand(server), "ssh -p 22 deploy@192.0.2.10");
  assert.equal(sshCommand({ ...server, details: undefined }), "ssh deploy@192.0.2.10");
  assert.equal(sshCommand({ ...server, username: "", address: "web-1.example.test" }), "ssh -p 22 web-1.example.test");
  assert.equal(sshCommand({ ...server, address: "2001:db8::1" }), "ssh -p 22 deploy@2001:db8::1");
  for (const address of ["", "-oProxyCommand=x", "a;b", "a b", "a\nb", "a\n", "$(b)", "`b`", "a|b", "a&b", "https://a.test", "a:22"]) {
    assert.equal(sshCommand({ ...server, address }), null, address);
  }
  for (const username of ["-l", "a;b", "a b", "a\n", "$(b)", "a@b"]) {
    assert.equal(sshCommand({ ...server, username }), null, username);
  }
  for (const protocol of ["SFTP", "RDP", "HTTPS", "Other"]) {
    assert.equal(sshCommand({ ...server, details: { protocol } }), null);
  }
  assert.equal(sshCommand({ ...server, type: "login", details: {} }), null);
});

test("Wi-Fi QR escapes delimiters and requires an explicit security type", () => {
  const wifi = { ...sample, type: "wifi" as const, address: "a;b", details: { security: "WPA/WPA2 Personal" } };
  assert.ok(wifiPayload(wifi) === "WIFI:T:WPA;S:a\\;b;P:a\\:/?#;;");
  assert.equal(wifiPayload({ ...wifi, details: {} }), null);
});

test("environment is searchable without indexing private fields", () => {
  const items = [{ ...sample, id: "id", type: "server" as const, spaceId: "s", lastUsedAt: 1,
    updatedAt: 1, environment: "Staging" as const, details: { sshKey: "excluded" } }];
  assert.equal(searchItems(items, new Map(), "staging").length, 1);
  assert.equal(searchItems(items, new Map(), "excluded").length, 0);
});

test("custom fields reject malformed, duplicate or oversized entries", () => {
  const problem = (customFields: ItemData["customFields"]) => detailProblem({ type: "server", customFields });
  const field = { label: "Reference", value: "sample" };
  assert.equal(problem([field]), null);
  assert.ok(problem([field, { ...field, label: " reference " }]));
  assert.ok(problem([{ ...field, value: "" }]));
  assert.ok(problem([{ ...field, label: " " }]));
  assert.ok(problem([{ ...field, value: "x".repeat(501) }]));
  assert.ok(problem(Array.from({ length: 11 }, (_, i) => ({ ...field, label: String(i) }))));
});
