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

export function availableLogins(contents: VaultContents, fresh: SealedVault, origin: string) {
  const rows = new Map(fresh.items.map(row => [row.id, row]));
  const versions = new Map(contents.spaces.map(space => [space.id, space.keyVersion]));
  return contents.items.filter(item => {
    const row = rows.get(item.id);
    return row && row.spaceId === item.spaceId && row.updatedAt === item.updatedAt &&
      row.keyVersion === versions.get(item.spaceId) && matchesLogin(item, origin);
  });
}
