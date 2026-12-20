export function tagsOf(text = "") {
  const tags = new Map<string, string>();
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
  }
  return [...tags.values()];
}

export type Library = { favorites: string[]; recent: string[]; list: boolean };
export const emptyLibrary: Library = { favorites: [], recent: [], list: false };
export type Change = { type: "favorite" | "access"; id: string } | { type: "layout"; list: boolean };

export function changeLibrary(state: Library, action: Change): Library {
  if (action.type === "layout") return { ...state, list: action.list };
  const { id } = action;
  if (action.type === "access") {
    if (state.recent[0] === id) return state;
    return { ...state, recent: [id, ...state.recent.filter(other => other !== id)].slice(0, 30) };
  }
  const favorites = state.favorites.includes(id)
    ? state.favorites.filter(other => other !== id) : [id, ...state.favorites];
  return { ...state, favorites };
}

export function inOrder<T extends { id: string }>(items: T[], ids: string[]) {
  const available = new Map(items.map(item => [item.id, item]));
  return ids.flatMap(id => available.get(id) ?? []);
}
