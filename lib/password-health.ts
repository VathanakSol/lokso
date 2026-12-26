// Everything here runs in the browser, because the server cannot read passwords.
import type { Item } from "./crypto/vault.ts";

/** 0 (trivial to guess) to 4 (very hard). */
export type Score = 0 | 1 | 2 | 3 | 4;
export type Rate = (password: string) => Score;

export const STRONG_ENOUGH: Score = 3;
const OLD_AFTER = 90 * 24 * 60 * 60_000;

export type Assess = (password: string) => { score: Score; estimate: string };
let assessment: Promise<Assess> | undefined;

/** Loaded on demand: the word lists are large. */
export function loadAssessment(): Promise<Assess> {
  assessment ??= Promise.all([
    import("@zxcvbn-ts/core"),
    import("@zxcvbn-ts/language-common"),
    import("@zxcvbn-ts/language-en"),
  ])
    .then(([{ ZxcvbnFactory }, common, english]) => {
      const checker = new ZxcvbnFactory({
        translations: english.translations,
        graphs: common.adjacencyGraphs,
        dictionary: { ...common.dictionary, ...english.dictionary },
      });
      return (password: string) => {
        const result = checker.check(password.slice(0, 100));
        return {
          score: result.score,
          estimate: result.crackTimes.offlineSlowHashingXPerSecond.display,
        };
      };
    })
    .catch((error) => {
      assessment = undefined;
      throw error;
    });
  return assessment;
}

export async function loadRater(): Promise<Rate> {
  const assess = await loadAssessment();
  return (password) => assess(password).score;
}

/** `checked` is how many entries have a password. With none, the score means nothing. */
export type Health = { checked: number; score: number; affected: number; weak: Item[]; reused: Item[]; old: Item[]; strong: Item[] };

export function checkHealth(all: Item[], rate: Rate, now = Date.now()): Health {
  // A server that uses an SSH key has no password to judge.
  const items = all.filter((item) => item.secret);
  const uses = new Map<string, number>();
  for (const { secret } of items) uses.set(secret, (uses.get(secret) ?? 0) + 1);

  const weak = items.filter((item) => rate(item.secret) < STRONG_ENOUGH);
  const reused = items.filter((item) => uses.get(item.secret)! > 1);
  const old = items.filter((item) => now - item.secretChangedAt > OLD_AFTER);

  // Each item counts by its worst problem: weak 0, reused 40, old 80, none 100.
  const points = items.map((item) =>
    weak.includes(item) ? 0 : reused.includes(item) ? 40 : old.includes(item) ? 80 : 100,
  );
  const total = points.reduce<number>((sum, value) => sum + value, 0);
  return {
    checked: items.length,
    score: items.length ? Math.round(total / items.length) : 100,
    strong: items.filter((_, index) => points[index] === 100),
    affected: points.filter((value) => value < 100).length,
    weak,
    reused,
    old,
  };
}
