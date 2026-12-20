import type { Item, SealedVault, VaultContents } from "./crypto/vault.ts";

export function matchesLogin(item: Pick<Item, "type" | "address">, origin: string) {
  const address = item.address.trim();
  if (item.type !== "login" || !address || /[\s\\]/.test(address)) return false;
  try {
    const url = new URL(address.includes("://") ? address : "https://" + address);
    return url.protocol === "https:" && !url.username && !url.password && url.origin === origin;
  } catch {
    return false;
  }
}

const canChange = (role: string) => role === "edit" || role === "manage";

/** Spaces this person can add to, if neither their role nor the key changed since the vault was loaded. */
export function openSpaces(contents: VaultContents, fresh: SealedVault) {
  const now = new Map(fresh.spaces.map(space => [space.id, space]));
  return contents.spaces.filter(space => {
    const row = now.get(space.id);
    return row && canChange(space.role) && canChange(row.role) && row.keyVersion === space.keyVersion;
  });
}

/** What was typed on a website: a new login for a space, or a new password for a saved one. */
export type Capture = { username: string; password: string } & (
  | { id: string }
  | { name: string; spaceId: string }
);

export function readCapture(value: unknown): Capture | null {
  const save = value as Record<string, unknown> | null;
  const text = (key: string, min: number, max: number) => {
    const each = save?.[key];
    return typeof each === "string" && each.length >= min && each.length <= max ? each : null;
  };
  const username = text("username", 0, 250);
  const password = text("password", 1, 4000);
  if (username === null || password === null) return null;
  const id = text("id", 1, 100);
  if (id) return { username, password, id };
  const name = text("name", 1, 100)?.trim();
  const spaceId = text("spaceId", 1, 100);
  return name && spaceId ? { username, password, name, spaceId } : null;
}

export function availableLogins(contents: VaultContents, fresh: SealedVault, origin: string) {
  const rows = new Map(fresh.items.map(row => [row.id, row]));
  const versions = new Map(contents.spaces.map(space => [space.id, space.keyVersion]));
  return contents.items.filter(item => {
    const row = rows.get(item.id);
    return row && row.spaceId === item.spaceId && row.updatedAt === item.updatedAt &&
      row.keyVersion === versions.get(item.spaceId) && matchesLogin(item, origin);
  });
}
