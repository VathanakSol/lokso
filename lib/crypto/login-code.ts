// 6-digit login codes for saved items (RFC 6238), made in the browser. The server never sees
// these keys. Codes for signing in to Lokso itself are in lib/auth/totp.ts.

export type LoginCode = { secret: Uint8Array<ArrayBuffer>; digits: number; period: number };

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Reads a setup key, or a whole otpauth:// link. Null if this kind is not supported. */
export function parseLoginCodeKey(input: string): LoginCode | null {
  let key = input.trim();
  let digits = 6;
  let period = 30;
  if (/^otpauth:/i.test(key)) {
    if (!URL.canParse(key) || !/^otpauth:\/\/totp\//i.test(key)) return null;
    const params = new URL(key).searchParams;
    if ((params.get("algorithm") ?? "SHA1").toUpperCase() !== "SHA1") return null;
    digits = Number(params.get("digits") ?? 6);
    period = Number(params.get("period") ?? 30);
    key = params.get("secret") ?? "";
  }
  const clean = key.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
  if (clean.length < 16 || [...clean].some((char) => !BASE32.includes(char))) return null;
  if (![6, 7, 8].includes(digits) || !Number.isInteger(period) || period < 10 || period > 300) {
    return null;
  }
  const bits = [...clean].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return {
    secret: Uint8Array.from(bits.match(/.{8}/g)!, (byte) => parseInt(byte, 2)),
    digits,
    period,
  };
}

/** What to tell someone whose setup key cannot be used, or null if it can. */
export function loginCodeKeyProblem(input: string): string | null {
  if (parseLoginCodeKey(input)) return null;
  if (/^\d{6}$/.test(input.replace(/[\s-]/g, ""))) {
    return "That’s a 6-digit code, which keeps changing. Paste the longer setup key shown next to the QR code, or leave it empty.";
  }
  return "That login code setup key doesn’t look right. Check it, or leave it empty.";
}

export async function loginCode({ secret, digits, period }: LoginCode, now = Date.now()) {
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(now / 1000 / period)));
  const mac = new DataView(await crypto.subtle.sign("HMAC", key, counter.buffer));
  const offset = mac.getUint8(mac.byteLength - 1) & 0xf;
  const number = (mac.getUint32(offset) & 0x7fffffff) % 10 ** digits;
  return String(number).padStart(digits, "0");
}
