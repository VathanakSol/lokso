import assert from "node:assert/strict";
import test from "node:test";
import { readLink } from "../cli/client.ts";
import { handleOpen } from "../lib/link-api.ts";
import { sealPrivateLink } from "../lib/crypto/private-link.ts";

const origin = "https://vault.example";
const makeLink = () => sealPrivateLink({
  type: "api-key", name: "Example", username: "", address: "", secret: crypto.randomUUID(),
});

test("CLI sends only the ID and decrypts a single opening locally", async () => {
  const { fragment, upload } = await makeLink();
  let remaining = 1;
  const send: typeof fetch = async (url, init) => {
    assert.equal(url, origin + "/api/v1/links/open");
    assert.equal(init?.redirect, "error");
    const request = new Request(url, init);
    assert.equal(request.method, "POST");
    assert.equal(request.body, null);
    const response = await handleOpen(request, async id => {
      assert.ok(id === upload.id);
      return remaining-- > 0 ? { ciphertext: upload.ciphertext, opensLeft: 0 } : null;
    });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  };
  const input = origin + "/link#" + fragment;
  const item = await readLink(origin, input, send);
  assert.ok(item.secret.length === 36);
  await assert.rejects(readLink(origin, input, send), /unavailable/);
});

test("invalid or mismatched links never contact the API", async () => {
  const { fragment } = await makeLink();
  let calls = 0;
  const send = async () => { calls++; return new Response(); };
  for (const site of [origin, "http://vault.example"]) {
    await assert.rejects(readLink(site, "http://vault.example/link#" + fragment, send));
  }
  await assert.rejects(readLink(origin, origin + "/link#invalid", send));
  assert.equal(calls, 0);
});

test("API denies malformed authorization and hides storage errors", async () => {
  let calls = 0;
  const request = (authorization: string) => handleOpen(
    new Request(origin, { headers: { authorization } }),
    async () => { calls++; throw new Error("internal"); },
  );
  assert.equal((await request("Bearer invalid")).status, 401);
  assert.equal(calls, 0);
  const response = await request("Bearer " + crypto.randomUUID());
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "");
});
