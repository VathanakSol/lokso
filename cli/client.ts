import { openPrivateLink, readFragment } from "../lib/crypto/private-link.ts";
import { isId } from "../lib/input.ts";

export async function readLink(origin: string, input: string, send = fetch) {
  const site = new URL(origin);
  if (site.origin !== origin || (site.protocol !== "https:" &&
      !(site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname)))) {
    throw new Error("Invalid vault origin");
  }
  const prefix = origin + "/link#";
  const link = input.startsWith(prefix) && readFragment(input.slice(prefix.length - 1));
  if (!link || !isId(link.id)) throw new Error("Invalid private link");
  const response = await send(origin + "/api/v1/links/open", {
    method: "POST",
    headers: { Authorization: "Bearer " + link.id },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Link unavailable");
  const { ciphertext } = await response.json();
  return openPrivateLink(link.id, link.key, ciphertext);
}
