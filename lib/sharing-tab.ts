import type { Role } from "./crypto/vault";

export function sharingTab(role: Role, items: readonly { id: string }[], itemId: string | null) {
  if (role !== "manage") return null;
  return items.some((item) => item.id === itemId) ? "links" : "people";
}
