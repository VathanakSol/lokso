// Reads password files exported from browsers and other password managers. Runs in the browser:
// the file holds readable passwords, so it must never be sent anywhere.
import { parseLoginCodeKey } from "./crypto/login-code.ts";
import type { ItemData } from "./items.ts";

export const MAX_FILE_SIZE = 5_000_000;
export const MAX_ENTRIES = 2000;

const LIMITS = { name: 100, address: 500, username: 250, secret: 4000, notes: 5000, totpKey: 1000 };

export type ImportEntry = {
  /** Where it was in the file, counting the first entry as 1. */
  row: number;
  data: ItemData;
  /** Something that will be left out or changed. */
  note: string | null;
};
export type SkippedEntry = { row: number; name: string; reason: string };
export type ImportFile = { entries: ImportEntry[]; skipped: SkippedEntry[] };

/** Column names used by Chrome, Edge, Firefox, Safari, Bitwarden, 1Password, LastPass and KeePass. */
const COLUMNS = {
  name: ["name", "title", "account"],
  address: ["url", "login_uri", "website", "web site", "website address", "login url", "urls"],
  username: ["username", "login_username", "login name", "user name", "login", "user"],
  email: ["email"],
  secret: ["password", "login_password"],
  notes: ["notes", "note", "extra", "comments", "comment"],
  totpKey: ["totp", "otpauth", "login_totp", "otp", "one-time password"],
  changed: ["timepasswordchanged"],
};
type Column = keyof typeof COLUMNS;

/** CSV as in RFC 4180. Null if a quote is never closed. */
export function parseCsv(text: string): string[][] | null {
  const firstLine = /^[^\r\n]*/.exec(text)![0];
  const separator = firstLine.includes(",") ? "," : firstLine.includes(";") ? ";" : "\t";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) return null;
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((each) => each.trim()));
}

function hostOf(address: string) {
  const url = address.includes("://") ? address : `https://${address}`;
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
}

/** A message for the user if the file cannot be used at all. */
export function readImport(bytes: Uint8Array, now = Date.now()): ImportFile | string {
  let text: string;
  try {
    const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
    // Fails rather than quietly changing letters in a password.
    text = new TextDecoder(utf16 ? "utf-16le" : "utf-8", { fatal: true }).decode(bytes);
  } catch {
    return "We couldn’t read the letters in this file. Save it again as “CSV UTF-8” and try once more.";
  }
  const rows = parseCsv(text);
  if (!rows) return "This file looks cut off or damaged. Please export it again.";
  const [header, ...body] = rows;
  if (!header || !body.length) return "This file has no passwords in it.";

  const titles = header.map((title) => title.trim().toLowerCase());
  const index = Object.fromEntries(
    Object.entries(COLUMNS).map(([column, names]) => [
      column,
      names.map((name) => titles.indexOf(name)).find((at) => at >= 0) ?? -1,
    ]),
  ) as Record<Column, number>;
  if (index.secret < 0) {
    return "We couldn’t find a password column. Choose the CSV file you exported from your browser or password manager.";
  }
  if (body.length > MAX_ENTRIES) {
    return `This file has ${body.length} entries. Split it into files of up to ${MAX_ENTRIES}.`;
  }

  const entries: ImportEntry[] = [];
  const skipped: SkippedEntry[] = [];
  body.forEach((cells, at) => {
    const row = at + 1;
    const get = (column: Column) => cells[index[column]] ?? "";
    // Bitwarden puts several addresses in one cell.
    const [address = "", ...others] = get("address")
      .split(/,(?=\s*[a-z][a-z\d+.-]*:\/\/)/i)
      .map((each) => each.trim());
    const username = get("username").trim() || get("email").trim();
    let name = get("name").trim() || hostOf(address) || address || username;
    const secret = get("secret");
    let notes = get("notes").trim();
    if (others.length) notes = [notes, `Other addresses: ${others.join(", ")}`].join("\n").trim();
    let totpKey = get("totpKey").trim();

    const skip = (reason: string) =>
      skipped.push({ row, name: name.slice(0, LIMITS.name) || `Entry ${row}`, reason });
    // A row with more or fewer cells than the titles may have its password in the wrong place.
    if (cells.length > titles.length && cells.slice(titles.length).some(Boolean)) {
      return skip("It has more columns than the rest of the file");
    }
    if (!secret) return skip("It has no password");
    if (!name) name = `Entry ${row}`;
    const tooLong = (
      [
        ["address", address],
        ["username", username],
        ["password", secret, LIMITS.secret],
        ["notes", notes],
      ] as const
    ).find(([field, value, limit]) => value.length > (limit ?? LIMITS[field as "notes"]));
    if (tooLong) return skip(`Its ${tooLong[0]} is too long`);

    const problems: string[] = [];
    if (name.length > LIMITS.name) {
      name = name.slice(0, LIMITS.name).trim();
      problems.push("The name will be shortened");
    }
    if (totpKey && (totpKey.length > LIMITS.totpKey || !parseLoginCodeKey(totpKey))) {
      totpKey = "";
      problems.push("Its login code can’t be used here and will be left out");
    }
    const changed = Number(get("changed"));
    entries.push({
      row,
      data: {
        type: "login",
        name,
        address,
        username,
        secret,
        notes,
        totpKey,
        // Most files don't say how old a password is.
        secretChangedAt: changed > 0 && changed <= now ? changed : now,
      },
      note: problems.join(". ") || null,
    });
  });
  return { entries, skipped };
}

const identity = ({ name, address, username, secret }: ItemData) =>
  JSON.stringify([name, address, username, secret]);

/** Rows that are already in the space, or that appear earlier in the same file. */
export function findDuplicates(entries: ImportEntry[], existing: ItemData[]) {
  const seen = new Set(existing.map(identity));
  return new Set(
    entries
      .filter(({ data }) => {
        const key = identity(data);
        if (seen.has(key)) return true;
        seen.add(key);
        return false;
      })
      .map(({ row }) => row),
  );
}
