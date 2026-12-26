// Named generator settings, such as "Bank: 16, no symbols". Kept on this device in the encrypted
// library (lib/library.ts). They hold settings only, never a password.
import type { GeneratorOptions } from "./crypto/generator.ts";

export const MOST_PRESETS = 10;
/** The same range as the length slider. A preset can never make a password shorter than this. */
export const SHORTEST = 8;
export const LONGEST = 64;

export type Preset = { id: string; label: string; options: GeneratorOptions };

export function presetFrom(label: string, options: GeneratorOptions, id = crypto.randomUUID()): Preset {
  return { id, label: label.trim().slice(0, 40) || describe(options), options: cleanOptions(options) };
}

/** A short name from the settings, used when none is typed: "16 · no symbols". */
export function describe({ length, capitals, numbers, symbols, easyToRead }: GeneratorOptions) {
  const left = [!capitals && "no capitals", !numbers && "no numbers", !symbols && "no symbols"];
  return [String(length), ...left, easyToRead && "easy to read"].filter(Boolean).join(" · ");
}

export function sameOptions(a: GeneratorOptions, b: GeneratorOptions) {
  return (
    a.length === b.length && a.capitals === b.capitals && a.numbers === b.numbers &&
    a.symbols === b.symbols && a.easyToRead === b.easyToRead
  );
}

function cleanOptions(value: Partial<GeneratorOptions>): GeneratorOptions {
  const length = Math.round(Number(value.length));
  return {
    length: Number.isFinite(length) ? Math.min(LONGEST, Math.max(SHORTEST, length)) : 24,
    capitals: value.capitals !== false,
    numbers: value.numbers !== false,
    symbols: value.symbols !== false,
    easyToRead: value.easyToRead === true,
  };
}

/** Presets as read back from this browser. Anything that does not look right is dropped or fixed. */
export function cleanPresets(value: unknown): Preset[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (each): each is { id: string; label?: unknown; options?: unknown } =>
        typeof each === "object" && each !== null && typeof each.id === "string",
    )
    .slice(0, MOST_PRESETS)
    .map((each) => {
      const options = cleanOptions(
        typeof each.options === "object" && each.options !== null ? each.options : {},
      );
      return {
        id: each.id.slice(0, 64),
        label: (typeof each.label === "string" ? each.label.slice(0, 40) : "") || describe(options),
        options,
      };
    });
}
