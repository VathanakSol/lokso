import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findDuplicates,
  type ImportFile,
  MAX_ENTRIES,
  parseCsv,
  readImport,
} from "../lib/import.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (text: string) => readImport(bytes(text), 5000) as ImportFile;
const first = (text: string) => read(text).entries[0].data;

test("CSV keeps quotes, commas and line breaks inside a password", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x ""y"", z","1\n2"\n'), [
    ["a", "b"],
    ['x "y", z', "1\n2"],
  ]);
  assert.deepEqual(parseCsv('a;b\n5" pipe;2'), [
    ["a", "b"],
    ['5" pipe', "2"],
  ]);
  assert.equal(parseCsv('a,b\n"never closed,1'), null);
});

test("files from common browsers and password managers", () => {
  const expected = { name: "Site", address: "https://site.example/", username: "me" };
  const files = {
    chrome: "name,url,username,password,note\nSite,https://site.example/,me, p@ss ,hi",
    safari: "Title,URL,Username,Password,Notes,OTPAuth\nSite,https://site.example/,me, p@ss ,hi,",
    bitwarden:
      "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Site,hi,,0,https://site.example/,me, p@ss ,",
    lastpass:
      "url,username,password,totp,extra,name,grouping,fav\nhttps://site.example/,me, p@ss ,,hi,Site,,0",
    keepass:
      '"Account","Login Name","Password","Web Site","Comments"\n"Site","me"," p@ss ","https://site.example/","hi"',
  };
  for (const [from, text] of Object.entries(files)) {
    const { name, address, username, secret, notes } = first(text);
    assert.deepEqual({ name, address, username }, expected, from);
    // Spaces can be part of a password.
    assert.equal(secret, " p@ss ", from);
    assert.equal(notes, "hi", from);
  }
});

test("Firefox has no names, but knows when a password changed", () => {
  const data = first(
    '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://www.site.example","me","p","","","{1}","1","2","3000"',
  );
  assert.equal(data.name, "site.example");
  assert.equal(data.secretChangedAt, 3000);
  assert.equal(first("name,password,timePasswordChanged\na,b,999999").secretChangedAt, 5000);
});

test("what can't be imported is explained, never dropped silently", () => {
  const long = "x".repeat(300);
  const { entries, skipped } = read(
    `name,url,username,password,notes,totp\nNote only,,,,text,\nLong,,,${"p".repeat(4001)},,\nOdd,,,p,,,extra\nOk,,,p,,nonsense\n${long},,,p,,`,
  );
  assert.deepEqual(
    skipped.map(({ row, reason }) => [row, reason]),
    [
      [1, "It has no password"],
      [2, "Its password is too long"],
      [3, "It has more columns than the rest of the file"],
    ],
  );
  assert.match(entries[0].note!, /login code/);
  assert.equal(entries[0].data.totpKey, "");
  assert.match(entries[1].note!, /shortened/);
});

test("several addresses: one is kept as the address, the rest go to notes", () => {
  const data = first(
    'name,login_uri,login_password\nA,"https://a.example/x,y,https://b.example",p',
  );
  assert.equal(data.address, "https://a.example/x,y");
  assert.equal(data.notes, "Other addresses: https://b.example");
});

test("unusable files get a message", () => {
  assert.match(readImport(bytes("a,b\n1,2")) as string, /password column/);
  assert.match(readImport(bytes("")) as string, /no passwords/);
  assert.match(readImport(bytes('name,password\n"a,b')) as string, /damaged/);
  // "é" saved in an old Windows encoding.
  assert.match(
    readImport(new Uint8Array([...bytes("name,password\na,p"), 0xe9, 0x0a])) as string,
    /UTF-8/,
  );
  const many = `password\n${"p\n".repeat(MAX_ENTRIES + 1)}`;
  assert.match(readImport(bytes(many)) as string, /Split it/);
});

test("marks at the start of a file and UTF-16 are handled", () => {
  assert.equal(first("\uFEFFname,password\nA,pä").secret, "pä");
  const text = "\uFEFFname,password\nA,pä";
  const utf16 = new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer);
  assert.equal((readImport(utf16) as ImportFile).entries[0].data.secret, "pä");
});

test("repeats are found in the file and in the space", () => {
  const { entries } = read("name,username,password\nA,me,1\nA,me,1\nA,me,2\nB,me,1");
  assert.deepEqual([...findDuplicates(entries, [entries[3].data])], [2, 4]);
});
