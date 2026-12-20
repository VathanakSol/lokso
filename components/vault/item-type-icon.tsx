import { Database, Globe, KeyRound, Server, Wifi, type LucideIcon } from "lucide-react";
import { ITEM_TYPES, type ItemType } from "@/lib/items";

const icons = {
  login: Globe,
  server: Server,
  database: Database,
  wifi: Wifi,
  "api-key": KeyRound,
} satisfies Record<ItemType, LucideIcon>;

export function ItemTypeIcon({ type, size = 20 }: { type: ItemType; size?: number }) {
  const Icon = icons[type];
  const label = ITEM_TYPES[type].title;
  return (
    <span className="inline-flex shrink-0" role="img" aria-label={label} title={label}>
      <Icon aria-hidden size={size} />
    </span>
  );
}
