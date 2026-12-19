// Who someone is, for sharing. Runs in the browser. Each person has one P-256 key pair. Two people
// combine their own private key with the other's public key and get the same secret, so something
// encrypted with it could only come from one of them. The server hands out public keys and could
// hand out its own instead, so a key is trusted only after its safety code was checked.
import {
  type Bytes,
  decrypt,
  encrypt,
  fromBase64Url,
  importAesKey,
  readableCode,
  toBase64Url,
  cleanCode,
} from "./keys.ts";

const CURVE = { name: "ECDH", namedCurve: "P-256" };
const CODE_LENGTH = 20;

export type Person = { id: string; publicKey: string };
/** Someone whose safety code was checked, under the name and email they had at that moment. */
export type Contact = Person & { name: string; email: string };
export type Identity = Person & { privateKey: CryptoKey; safetyCode: string };

const encoder = new TextEncoder();
const encode = (text: string): Bytes => encoder.encode(text);
const decode = (bytes: Bytes) => new TextDecoder().decode(bytes);

/** 100 bits of a hash, so nobody can make another key with the same code. */
export async function safetyCodeOf({ id, publicKey }: Person) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    encode(`secret-key:v1:safety-code:${id}:${publicKey}`),
  );
  const code = readableCode(new Uint8Array(hash).slice(0, 20));
  return code.slice(0, CODE_LENGTH + CODE_LENGTH / 4 - 1);
}

export async function matchesSafetyCode(person: Person, typed: string) {
  return cleanCode(typed) === cleanCode(await safetyCodeOf(person));
}

export async function createKeyPair(accountKey: CryptoKey, userId: string) {
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const publicKey = toBase64Url(
    new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const secret = encode(JSON.stringify({ d: jwk.d, publicKey }));
  return {
    publicKey,
    wrappedPrivateKey: await encrypt(accountKey, secret, "private-key", userId),
  };
}

/** Null for an account made before sharing existed: its key pair has to be replaced. */
export async function openIdentity(
  accountKey: CryptoKey,
  wrappedPrivateKey: string,
  userId: string,
): Promise<Identity | null> {
  const secret = await decrypt(accountKey, wrappedPrivateKey, "private-key", userId);
  if (secret[0] !== "{".charCodeAt(0)) return null;
  // The public key comes from here, not from the server, so the safety code is always our own.
  const { d, publicKey } = JSON.parse(decode(secret)) as { d: string; publicKey: string };
  const point = fromBase64Url(publicKey);
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: toBase64Url(point.slice(1, 33)),
    y: toBase64Url(point.slice(33)),
    d,
  };
  const privateKey = await crypto.subtle.importKey("jwk", jwk, CURVE, false, ["deriveBits"]);
  return {
    id: userId,
    publicKey,
    privateKey,
    safetyCode: await safetyCodeOf({ id: userId, publicKey }),
  };
}

/** The key only these two people can work out. */
export async function pairKey(me: Identity, other: Person) {
  if (me.id === other.id) throw new Error("Cannot share with yourself");
  const theirs = await crypto.subtle.importKey("raw", fromBase64Url(other.publicKey), CURVE, false, []);
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: theirs },
    me.privateKey,
    256,
  );
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]);
  const both = [`${me.id}:${me.publicKey}`, `${other.id}:${other.publicKey}`].sort().join(":");
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: encode(`secret-key:v1:pair:${both}`),
    },
    base,
    256,
  );
  return importAesKey(new Uint8Array(bits));
}

// --- People whose safety code was checked. Encrypted with the account key, so the server cannot
// add or change one. ---

const contactOwner = (userId: string, contactId: string) => `${userId}:${contactId}`;

export const sealContact = (
  accountKey: CryptoKey,
  userId: string,
  { id, publicKey, name, email }: Contact,
) =>
  encrypt(
    accountKey,
    encode(JSON.stringify({ publicKey, name, email })),
    "contact",
    contactOwner(userId, id),
  );

export const openContact = async (
  accountKey: CryptoKey,
  userId: string,
  contactId: string,
  sealed: string,
): Promise<Contact> => ({
  ...JSON.parse(
    decode(await decrypt(accountKey, sealed, "contact", contactOwner(userId, contactId))),
  ),
  id: contactId,
});

/**
 * The checked contact behind what the server calls this person. Undefined if it now gives them
 * another name or email: it could be passing off one checked person as another.
 */
export function findContact(
  contacts: Map<string, Contact>,
  person: { id: string; name: string; email: string },
) {
  const contact = contacts.get(person.id);
  return contact?.name === person.name && contact.email === person.email ? contact : undefined;
}
