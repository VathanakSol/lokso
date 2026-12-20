import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findContact,
  type Identity,
  matchesSafetyCode,
  openIdentity,
  pairKey,
  safetyCodeOf,
  sealContact,
} from "../lib/crypto/identity.ts";
import { createAccountKeys, encrypt, importAesKey, randomBytes } from "../lib/crypto/keys.ts";
import { openPrivateLink, readFragment, sealPrivateLink } from "../lib/crypto/private-link.ts";
import {
  openVault,
  type SealedVault,
  sealItem,
  sealNewSpace,
  sealSpaceKeyFor,
  sealWithNewKey,
} from "../lib/crypto/vault.ts";

async function makePerson(name: string) {
  const { accountKey, upload } = await createAccountKeys(`${name} has a long password`);
  const { userId, wrappedPrivateKey, publicKey } = upload;
  const identity = (await openIdentity(accountKey, wrappedPrivateKey, userId)) as Identity;
  const sender = { id: userId, name, email: `${name}@example.com`, publicKey };
  return { accountKey, identity, sender, userId, wrappedPrivateKey };
}
type Person = Awaited<ReturnType<typeof makePerson>>;

const [dara, sokha, eve] = await Promise.all(["dara", "sokha", "eve"].map(makePerson));
const data = {
  type: "login" as const,
  name: "VPN gateway",
  address: "",
  username: "",
  secret: "a secret worth keeping",
  notes: "a private note",
  secretChangedAt: 1,
};
const { space, upload } = await sealNewSpace("Production", dara.accountKey, dara.userId);
const item = { ...(await sealItem(data, space)), updatedAt: 1, lastUsedAt: null };
const listed = {
  id: space.id,
  encryptedName: upload.encryptedName,
  keyVersion: 1,
  role: "view" as const,
  memberCount: 2,
  needsNewKey: false,
};

async function vaultOf(
  me: Person,
  key: { senderId: string | null; wrappedKey: string },
  trusted: Person[],
  senders: Person[] = [dara],
): Promise<SealedVault> {
  return {
    userId: me.userId,
    wrappedPrivateKey: me.wrappedPrivateKey,
    contacts: await Promise.all(
      trusted.map(async ({ sender }) => ({
        id: sender.id,
        encryptedPublicKey: await sealContact(me.accountKey, me.userId, sender),
      })),
    ),
    senders: senders.map(({ sender }) => sender),
    spaces: [listed],
    keys: [{ spaceId: space.id, keyVersion: 1, ...key }],
    items: [item],
  };
}
const fromDara = {
  senderId: dara.userId,
  wrappedKey: await sealSpaceKeyFor(sokha.sender, space, dara.identity),
};

test("a shared space opens for the person it was sent to, once they know the sender", async () => {
  const before = await openVault(await vaultOf(sokha, fromDara, []), sokha.accountKey);
  assert.equal(before.spaces.length + before.items.length + before.unreadable, 0);
  assert.equal(before.pending[0].sender.name, "dara");

  const after = await openVault(await vaultOf(sokha, fromDara, [dara]), sokha.accountKey);
  assert.equal(after.spaces[0].name, "Production");
  assert.equal(after.items[0].secret, data.secret);
  assert.equal(after.pending.length, 0);
});

test("nobody else can open it", async () => {
  const vault = await openVault(await vaultOf(eve, fromDara, [dara]), eve.accountKey);
  assert.equal(vault.spaces.length, 0);
  assert.equal(vault.unreadable, 2);
});

test("the server cannot send a space in a teammate's name", async () => {
  // Eve stands in for the server: she knows every public key and claims to be Dara.
  const forged = {
    senderId: dara.userId,
    wrappedKey: await sealSpaceKeyFor(sokha.sender, space, { ...eve.identity, id: dara.userId }),
  };
  const faked = { ...dara, sender: { ...dara.sender, publicKey: eve.sender.publicKey } };
  const vault = await openVault(await vaultOf(sokha, forged, [dara], [faked]), sokha.accountKey);
  assert.equal(vault.spaces.length, 0);
  assert.equal(vault.unreadable, 2);

  // Before Sokha knows Dara, the swapped key is caught by Dara's real safety code.
  const { safetyCode } = dara.identity;
  assert.equal(await matchesSafetyCode(faked.sender, safetyCode), false);
  assert.equal(await matchesSafetyCode(dara.sender, safetyCode), true);
});

test("the server cannot add a trusted person", async () => {
  const sealed = await vaultOf(sokha, fromDara, []);
  const planted = await sealContact(await importAesKey(randomBytes(32)), sokha.userId, eve.sender);
  sealed.contacts = [{ id: eve.userId, encryptedPublicKey: planted }];
  assert.equal((await openVault(sealed, sokha.accountKey)).contacts.size, 0);
});

test("a checked person cannot be passed off as someone else", async () => {
  const sealed = await vaultOf(sokha, fromDara, [dara]);
  const { contacts } = await openVault(sealed, sokha.accountKey);
  assert.ok(findContact(contacts, dara.sender));
  assert.equal(findContact(contacts, { ...dara.sender, name: "Alice" }), undefined);
  assert.equal(findContact(contacts, { ...dara.sender, email: "alice@example.com" }), undefined);
});

test("a malformed item is reported, not shown", async () => {
  const bad = { ...(await sealItem({} as typeof data, space)), updatedAt: 1, lastUsedAt: null };
  const sealed = await vaultOf(sokha, fromDara, [dara]);
  sealed.items.push(bad);
  const vault = await openVault(sealed, sokha.accountKey);
  assert.equal(vault.items.length, 1);
  assert.deepEqual(vault.unreadableItems, [{ id: bad.id, spaceId: space.id, updatedAt: 1, trashed: false }]);
});

test("a safety code can be typed loosely, but not wrongly", async () => {
  const code = await safetyCodeOf(dara.sender);
  assert.match(code, /^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
  const loose = code.toLowerCase().replaceAll("-", " ").replaceAll("0", "o").replaceAll("1", "l");
  assert.equal(await matchesSafetyCode(dara.sender, loose), true);
  assert.equal(await matchesSafetyCode(dara.sender, code.slice(0, -1)), false);
  assert.equal(await matchesSafetyCode(dara.sender, ""), false);
});

test("two people work out the same key, and a third does not", async () => {
  const here = await pairKey(dara.identity, sokha.sender);
  const text = await encrypt(here, randomBytes(8), "test", "x");
  const { decrypt } = await import("../lib/crypto/keys.ts");
  await decrypt(await pairKey(sokha.identity, dara.sender), text, "test", "x");
  await assert.rejects(
    pairKey(eve.identity, dara.sender).then((key) => decrypt(key, text, "test", "x")),
  );
});

test("after a new key, people who stay can open everything and the old key opens nothing", async () => {
  const mine = { senderId: null, wrappedKey: upload.wrappedKey };
  const before = await openVault(await vaultOf(dara, mine, []), dara.accountKey);
  const next = await sealWithNewKey(
    before.spaces[0],
    before.items,
    [sokha.sender],
    dara.identity,
    dara.accountKey,
  );
  const renewed = async (me: Person, senderId: string | null, wrappedKey: string, version = 2) => {
    const sealed = await vaultOf(me, { senderId, wrappedKey }, me === dara ? [] : [dara]);
    sealed.spaces = [{ ...listed, encryptedName: next.encryptedName, keyVersion: 2 }];
    sealed.keys[0].keyVersion = version;
    sealed.items = [{ ...item, encryptedData: next.items[0].encryptedData, keyVersion: 2 }];
    return openVault(sealed, me.accountKey);
  };
  const keyOf = (id: string) => next.keys.find((key) => key.userId === id)!.wrappedKey;
  for (const vault of [
    await renewed(dara, null, keyOf(dara.userId)),
    await renewed(sokha, dara.userId, keyOf(sokha.userId)),
  ]) {
    assert.equal(vault.spaces[0].name, "Production");
    const { id, spaceId, updatedAt, lastUsedAt, ...rest } = vault.items[0];
    assert.deepEqual(rest, data);
    assert.ok(id && spaceId && updatedAt && lastUsedAt);
  }
  // The server brings back the space as it was before.
  const rolledBack = await openVault(await vaultOf(dara, mine, []), dara.accountKey, {
    [space.id]: 2,
  });
  assert.equal(rolledBack.spaces.length + rolledBack.items.length, 0);
  // The old key, put in place of the new one.
  const left = await renewed(sokha, dara.userId, fromDara.wrappedKey);
  assert.equal(left.spaces.length + left.items.length, 0);
});

test("an account made before sharing is recognised, so its key pair can be replaced", async () => {
  const old = await encrypt(
    dara.accountKey,
    new Uint8Array([0x30, 0x82, 1, 2]),
    "private-key",
    dara.userId,
  );
  assert.equal(await openIdentity(dara.accountKey, old, dara.userId), null);
});

test("a private link opens only with the whole link and leaves out notes", async () => {
  const extended = { ...data, versions: [{ secret: data.secret, changedAt: 1 }], customFields: [{ label: "Extra", value: "sample" }] };
  const { fragment, upload: sent } = await sealPrivateLink(extended);
  const link = readFragment(`#${fragment}`)!;
  const contents = await openPrivateLink(link.id, link.key, sent.ciphertext);
  assert.equal(contents.secret, data.secret);
  assert.ok(!("notes" in contents));
  assert.ok(!("customFields" in contents));
  assert.ok(!("versions" in contents));
  assert.ok(!JSON.stringify(sent).includes(link.key));
  await assert.rejects(openPrivateLink(crypto.randomUUID(), link.key, sent.ciphertext));
  assert.equal(readFragment(`#${fragment.slice(0, -1)}`), null);
});

test("a trashed password survives key rotation without reappearing in active items", async () => {
  const sealed = await vaultOf(dara, { senderId: null, wrappedKey: upload.wrappedKey }, []);
  sealed.spaces[0] = { ...listed, role: "manage" };
  sealed.items[0] = { ...item, trashedAt: 1 };
  const before = await openVault(sealed, dara.accountKey);
  assert.equal(before.items.length, 0);
  assert.equal(before.trash.length, 1);
  const next = await sealWithNewKey(
    before.spaces[0], [...before.items, ...before.trash], [], dara.identity, dara.accountKey,
  );
  sealed.spaces[0] = { ...sealed.spaces[0], keyVersion: 2, encryptedName: next.encryptedName };
  sealed.keys[0] = { ...sealed.keys[0], keyVersion: 2, wrappedKey: next.keys[0].wrappedKey };
  sealed.items[0] = { ...sealed.items[0], keyVersion: 2, encryptedData: next.items[0].encryptedData };
  const after = await openVault(sealed, dara.accountKey);
  assert.equal(after.items.length, 0);
  assert.equal(after.trash[0].id, item.id);
  sealed.items[0].trashedAt = null;
  assert.equal((await openVault(sealed, dara.accountKey)).items[0].id, item.id);
});
