import { cleanPresets, MOST_PRESETS, type Preset } from "./presets.ts";
import { cleanTemplates, MOST_TEMPLATES, type Template } from "./templates.ts";

export function tagsOf(text = "") {
  const tags = new Map<string, string>();
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
  }
  return [...tags.values()];
}

export type Library = { favorites: string[]; recent: string[]; list: boolean; templates: Template[]; presets: Preset[] };
export const emptyLibrary: Library = { favorites: [], recent: [], list: false, templates: [], presets: [] };
export type Change =
  | { type: "favorite" | "access"; id: string }
  | { type: "layout"; list: boolean }
  | { type: "saveTemplate"; template: Template }
  | { type: "deleteTemplate"; id: string }
  | { type: "savePreset"; preset: Preset }
  | { type: "deletePreset"; id: string };

const ids = (value: unknown) =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

/** A library as read back from this browser. Older ones have no templates. */
export function readLibrary(value: Partial<Library>): Library {
  return {
    favorites: ids(value.favorites),
    recent: ids(value.recent),
    list: value.list === true,
    templates: cleanTemplates(value.templates),
    presets: cleanPresets(value.presets),
  };
}

export function changeLibrary(state: Library, action: Change): Library {
  if (action.type === "layout") return { ...state, list: action.list };
  if (action.type === "saveTemplate") {
    const others = state.templates.filter(other => other.id !== action.template.id);
    return { ...state, templates: [action.template, ...others].slice(0, MOST_TEMPLATES) };
  }
  if (action.type === "savePreset") {
    const others = state.presets.filter(other => other.id !== action.preset.id);
    return { ...state, presets: [...others, action.preset].slice(-MOST_PRESETS) };
  }
  if (action.type === "deletePreset") {
    return { ...state, presets: state.presets.filter(other => other.id !== action.id) };
  }
  if (action.type === "deleteTemplate") {
    return { ...state, templates: state.templates.filter(other => other.id !== action.id) };
  }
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

/** Home shows all items until the first available item has been opened. */
export function homeList<T extends { id: string }>(items: T[], state: Library, favorites: boolean) {
  const ordered = inOrder(items, favorites ? state.favorites : state.recent);
  return {
    items: (favorites || ordered.length ? ordered : items).slice(0, 6),
    total: favorites ? ordered.length : items.length,
    label: favorites ? "Favorites" : ordered.length ? "Recently accessed" : "Your passwords",
  };
}
