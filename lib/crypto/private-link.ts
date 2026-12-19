// One password for someone without an account. Runs in the browser. The key is only in the part of
// the link after #, which browsers do not send to servers.
import type { ItemType } from "../items.ts";
import { decrypt, encrypt, fromBase64Url, importAesKey, randomBytes, toBase64Url } from "./keys.ts";

/** Notes and login codes are left out on purpose. */
export type LinkContents = {
  type: ItemType;
  name: string;
  address: string;
  username: string;
  secret: string;
};

export async function sealPrivateLink({ type, name, address, username, secret }: LinkContents) {
  const id = crypto.randomUUID();
  const raw = randomBytes(32);
  const contents = new TextEncoder().encode(
    JSON.stringify({ type, name, address, username, secret }),
  );
  return {
    /** Goes after the # and must never reach the server as one piece. */
    fragment: `${id}.${toBase64Url(raw)}`,
    upload: { id, ciphertext: await encrypt(await importAesKey(raw), contents, "link", id) },
  };
}

export function readFragment(hash: string) {
  const match = /^#?([0-9a-f-]{36})\.([\w-]{43})$/.exec(hash);
  return match && { id: match[1], key: match[2] };
}

export async function openPrivateLink(id: string, key: string, ciphertext: string) {
  const raw = await decrypt(await importAesKey(fromBase64Url(key)), ciphertext, "link", id);
  return JSON.parse(new TextDecoder().decode(raw)) as LinkContents;
}
