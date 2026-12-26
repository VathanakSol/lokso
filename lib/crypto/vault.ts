import { validVersions } from "../versions.ts";
import { detailProblem } from "../item-details.ts";
// Spaces and items. Runs in the browser. Each space has its own key, which encrypts its name and
// items. The space key is encrypted with the account key, or with the key shared by two people when
// someone else sent it. Never with a public key alone: the server knows that one, so it could
// plant a space it can read.
import { ITEM_TYPES, type ItemData } from "../items.ts";
import { type Contact, type Identity, openContact, openIdentity, pairKey, type Person } from "./identity.ts";
import { type Bytes, decrypt, encrypt, importAesKey, randomBytes } from "./keys.ts";

export type Role = "view" | "edit" | "manage";

/** What the server returns. */
export type SealedVault = {
  userId: string;
  wrappedPrivateKey: string;
  contacts: { id: string; encryptedPublicKey: string }[];
  /** People who sent this user a space key, as the server describes them. */
  senders: Sender[];
  spaces: {
    id: string;
    encryptedName: string;
    keyVersion: number;
    role: Role;
    memberCount: number;
    needsNewKey: boolean;
  }[];
  keys: { spaceId: string; keyVersion: number; senderId: string | null; wrappedKey: string }[];
  items: {
    id: string;
    spaceId: string;
    keyVersion: number;
    encryptedData: string;
    updatedAt: number;
    lastUsedAt: number | null;
    trashedAt?: number | null;
  }[];
};

export type Sender = Person & { name: string; email: string };
/** A space from someone whose safety code has not been checked yet. */
export type PendingShare = { spaceId: string; role: Role; sender: Sender };

export type Space = {
  id: string;
  name: string;
  role: Role;
  memberCount: number;
  keyVersion: number;
  needsNewKey: boolean;
  key: CryptoKey;
};
export type Item = ItemData & {
  id: string;
  spaceId: string;
  updatedAt: number;
  lastUsedAt: number;
};
export type VaultContents = {
  spaces: Space[];
  items: Item[];
  trash: Item[];
  /** Null until an account made before sharing has replaced its key pair. */
  identity: Identity | null;
  /** People whose safety code was checked. */
  contacts: Map<string, Contact>;
  pending: PendingShare[];
  /** Entries that could not be decrypted, so the user can be told rather than left guessing. */
  unreadable: number;
  /** The items among them, so a manager can delete them. */
  unreadableItems: { id: string; spaceId: string; updatedAt: number; trashed: boolean }[];
};

/** The newest key version seen of each space. */
export type SeenVersions = Record<string, number>;

const decoder = new TextDecoder();
const encode = (text: string): Bytes => new TextEncoder().encode(text);

const keyOwner = (spaceId: string, keyVersion: number, userId: string) =>
  `${spaceId}:${keyVersion}:${userId}`;
const sharedKeyOwner = (spaceId: string, keyVersion: number, from: string, to: string) =>
  `${spaceId}:${keyVersion}:${from}:${to}`;
const nameOwner = (spaceId: string, keyVersion: number) => `${spaceId}:${keyVersion}`;
const itemOwner = (spaceId: string, keyVersion: number, itemId: string) =>
  `${spaceId}:${keyVersion}:${itemId}`;

const opened = <T>(results: PromiseSettledResult<T>[]) =>
  results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));

/** A teammate can save anything in a shared space, so check it before a screen relies on it. */
export function readItem(text: string): ItemData {
  const data = JSON.parse(text) as ItemData;
  const texts = [data.name, data.address, data.username, data.secret, data.notes];
  if (
    !Object.hasOwn(ITEM_TYPES, data.type) ||
    detailProblem(data) ||
    !texts.every((value) => typeof value === "string") ||
    !data.name.trim() ||
    !["string", "undefined"].includes(typeof data.totpKey) ||
    (data.tags !== undefined && (typeof data.tags !== "string" || data.tags.length > 300)) ||
    !validVersions(data.versions) ||
    !Number.isFinite(data.secretChangedAt) ||
    (data.keyChangedAt !== undefined && !Number.isFinite(data.keyChangedAt))
  ) {
    throw new Error("Not an item");
  }
  return data;
}

/**
 * `seen` stops the server from bringing back a space as it was before its key was replaced, which
 * would let someone who was removed read what is saved next.
 */
export async function openVault(
  sealed: SealedVault,
  accountKey: CryptoKey,
  seen: SeenVersions = {},
): Promise<VaultContents> {
  const { userId } = sealed;
  const identity = await openIdentity(accountKey, sealed.wrappedPrivateKey, userId);
  const contacts = new Map(
    opened(
      await Promise.allSettled(
        sealed.contacts.map(
          async ({ id, encryptedPublicKey }) =>
            [id, await openContact(accountKey, userId, id, encryptedPublicKey)] as const,
        ),
      ),
    ),
  );

  const keys = new Map<string, CryptoKey>();
  const waiting = new Map<string, Sender>();
  await Promise.allSettled(
    sealed.keys.map(async ({ spaceId, keyVersion, senderId, wrappedKey }) => {
      let raw: Bytes;
      if (senderId === null) {
        const owner = keyOwner(spaceId, keyVersion, userId);
        raw = await decrypt(accountKey, wrappedKey, "space-key", owner);
      } else {
        const contact = contacts.get(senderId);
        const sender = sealed.senders.find((each) => each.id === senderId);
        if (!contact) {
          if (sender) waiting.set(`${spaceId}:${keyVersion}`, sender);
          return;
        }
        if (!identity) return;
        const owner = sharedKeyOwner(spaceId, keyVersion, senderId, userId);
        const key = await pairKey(identity, contact);
        raw = await decrypt(key, wrappedKey, "shared-space-key", owner);
      }
      keys.set(`${spaceId}:${keyVersion}`, await importAesKey(raw, true));
    }),
  );
  const pending = sealed.spaces.flatMap(({ id, keyVersion, role }): PendingShare[] => {
    const sender = waiting.get(`${id}:${keyVersion}`);
    return sender ? [{ spaceId: id, role, sender }] : [];
  });
  const isPending = new Set(pending.map(({ spaceId }) => spaceId));
  const sealedSpaces = sealed.spaces.filter(({ id }) => !isPending.has(id));
  const sealedItems = sealed.items.filter(({ spaceId }) => !isPending.has(spaceId));
  const versions = new Map(sealed.spaces.map(({ id, keyVersion }) => [id, keyVersion]));
  const keyFor = (spaceId: string, keyVersion: number) => {
    // Replacing a key covers every item, so nothing should be left under an older one.
    if (versions.get(spaceId) !== keyVersion || keyVersion < (seen[spaceId] ?? 0)) {
      throw new Error("Old key version");
    }
    const key = keys.get(`${spaceId}:${keyVersion}`);
    if (!key) throw new Error("Missing space key");
    return key;
  };

  const spaces = opened(
    await Promise.allSettled(
      sealedSpaces.map(async ({ encryptedName, ...space }): Promise<Space> => {
        const key = keyFor(space.id, space.keyVersion);
        const owner = nameOwner(space.id, space.keyVersion);
        const name = decoder.decode(await decrypt(key, encryptedName, "space-name", owner));
        return { ...space, key, name };
      }),
    ),
  );
  const items = opened(
    await Promise.allSettled(
      sealedItems.map(async (item): Promise<Item> => {
        const key = keyFor(item.spaceId, item.keyVersion);
        const owner = itemOwner(item.spaceId, item.keyVersion, item.id);
        const text = decoder.decode(await decrypt(key, item.encryptedData, "item", owner));
        return {
          ...readItem(text),
          id: item.id,
          spaceId: item.spaceId,
          updatedAt: item.updatedAt,
          lastUsedAt: item.lastUsedAt ?? item.updatedAt,
        };
      }),
    ),
  );
  const trashed = new Set(sealedItems.filter(item => item.trashedAt != null).map(item => item.id));
  const readable = new Set(items.map(({ id }) => id));
  return {
    unreadableItems: sealedItems
      .filter(({ id }) => !readable.has(id))
      .map(({ id, spaceId, updatedAt, trashedAt }) => ({ id, spaceId, updatedAt, trashed: trashedAt != null })),
    spaces: spaces.sort((a, b) => a.name.localeCompare(b.name)),
    trash: items.filter(item => trashed.has(item.id)).sort((a, b) => b.updatedAt - a.updatedAt),
    items: items.filter(item => !trashed.has(item.id)).sort((a, b) => b.lastUsedAt - a.lastUsedAt),
    identity,
    contacts,
    pending,
    unreadable: sealedSpaces.length - spaces.length + sealedItems.length - items.length,
  };
}

/** Makes a space only this user can open. Only `upload` may be sent to the server. */
export function sealSpaceName({ id, keyVersion, key }: Pick<Space, "id" | "keyVersion" | "key">, name: string) {
  return encrypt(key, encode(name), "space-name", nameOwner(id, keyVersion));
}

export async function sealNewSpace(name: string, accountKey: CryptoKey, userId: string) {
  const id = crypto.randomUUID();
  const keyVersion = 1;
  const raw = randomBytes(32);
  const key = await importAesKey(raw, true);
  return {
    space: { id, keyVersion, key },
    upload: {
      id,
      encryptedName: await sealSpaceName({ id, keyVersion, key }, name),
      wrappedKey: await encrypt(accountKey, raw, "space-key", keyOwner(id, keyVersion, userId)),
    },
  };
}

export async function sealItem(
  data: ItemData,
  { id: spaceId, keyVersion, key }: Pick<Space, "id" | "keyVersion" | "key">,
  id: string = crypto.randomUUID(),
) {
  const owner = itemOwner(spaceId, keyVersion, id);
  return {
    id,
    spaceId,
    keyVersion,
    encryptedData: await encrypt(key, encode(JSON.stringify(data)), "item", owner),
  };
}

/** The space's key, encrypted so that only this person can open it and knows who sent it. */
export async function sealSpaceKeyFor(
  person: Person,
  { id, keyVersion, key }: Pick<Space, "id" | "keyVersion" | "key">,
  me: Identity,
) {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const owner = sharedKeyOwner(id, keyVersion, me.id, person.id);
  return encrypt(await pairKey(me, person), raw, "shared-space-key", owner);
}

/** Only what was encrypted, including anything a newer version of the app may have added. */
export function dataOf(item: Item): ItemData {
  const data: ItemData & Partial<Item> = { ...item };
  delete data.id;
  delete data.spaceId;
  delete data.updatedAt;
  delete data.lastUsedAt;
  return data;
}

/** Encrypts a whole space again with a new key, for the people who still belong to it. */
export async function sealWithNewKey(
  space: Space,
  items: Item[],
  others: Person[],
  me: Identity,
  accountKey: CryptoKey,
) {
  const { id } = space;
  const keyVersion = space.keyVersion + 1;
  const raw = randomBytes(32);
  const key = await importAesKey(raw, true);
  const next = { id, keyVersion, key };
  return {
    spaceId: id,
    keyVersion,
    encryptedName: await encrypt(
      key,
      encode(space.name),
      "space-name",
      nameOwner(id, keyVersion),
    ),
    keys: [
      {
        userId: me.id,
        wrappedKey: await encrypt(
          accountKey,
          raw,
          "space-key",
          keyOwner(id, keyVersion, me.id),
        ),
      },
      ...(await Promise.all(
        others.map(async (person) => ({
          userId: person.id,
          wrappedKey: await sealSpaceKeyFor(person, next, me),
        })),
      )),
    ],
    items: await Promise.all(
      items.map(async (item) => {
        const { encryptedData } = await sealItem(dataOf(item), next, item.id);
        return { id: item.id, encryptedData, updatedAt: item.updatedAt };
      }),
    ),
  };
}
