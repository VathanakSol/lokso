export type GeneratorOptions = {
  length: number;
  capitals: boolean;
  numbers: boolean;
  symbols: boolean;
  /** Leaves out characters that look or sound alike. */
  easyToRead: boolean;
};

export const DEFAULT_OPTIONS: GeneratorOptions = {
  length: 24,
  capitals: true,
  numbers: true,
  symbols: true,
  easyToRead: false,
};

const CONFUSING = /[Il1O0o|`'"]/g;

/** An evenly spread random index. A plain remainder would favour the first characters. */
function randomIndex(size: number): number {
  const limit = 256 - (256 % size);
  for (;;) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < limit) return byte % size;
  }
}

export function generatePassword(options: GeneratorOptions): string {
  const groups = [
    "abcdefghijklmnopqrstuvwxyz",
    options.capitals ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "",
    options.numbers ? "0123456789" : "",
    options.symbols ? "!#$%&*+-=?@^_~" : "",
  ]
    .map((group) => (options.easyToRead ? group.replace(CONFUSING, "") : group))
    .filter(Boolean);
  const alphabet = groups.join("");

  // Start over until every chosen kind appears. Forcing one in would make positions predictable.
  for (;;) {
    const password = Array.from(
      { length: options.length },
      () => alphabet[randomIndex(alphabet.length)],
    ).join("");
    if (groups.every((group) => [...group].some((char) => password.includes(char)))) {
      return password;
    }
  }
}
