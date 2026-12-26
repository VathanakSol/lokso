import type { Item, Space } from "@/lib/crypto/vault";

export const COLORS = [
  "bg-violet-100 text-violet-800",
  "bg-blue-100 text-blue-700",
  "bg-green-100 text-green-700",
  "bg-amber-100 text-amber-700",
  "bg-pink-100 text-pink-700",
  "bg-sky-100 text-sky-700",
];

/** One colour per item, the same on every screen. */
export const colorsFor = (items: Item[]) =>
  new Map(
    [...items]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((item, index) => [item.id, COLORS[index % COLORS.length]]),
  );

export function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...words[0]];
  return letters.slice(0, 2).join("").toUpperCase();
}

export const peopleIn = ({ memberCount }: Pick<Space, "memberCount">) =>
  memberCount === 1 ? "Only you" : `${memberCount} people`;

/** Items where every word typed appears in the name, address, username or space. */
export function searchItems(items: Item[], spaceNames: Map<string, string>, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = [item.name, item.address, item.username, item.environment ?? "", item.tags ?? "", spaceNames.get(item.spaceId) ?? ""]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** A link that is safe to open, or null. Saved text could otherwise hold a javascript: link. */
export function websiteLink(address: string): string | null {
  const text = address.trim();
  if (!text || /\s/.test(text)) return null;
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(url)) return null;
  const { protocol, href } = new URL(url);
  return protocol === "https:" || protocol === "http:" ? href : null;
}

export function confirmsSpaceDeletion(name: string, typed: string) {
  return typed.trim().length > 0 && typed.trim() === name.trim();
}
