import { createItem, loadVault, recordUse, updateItem } from "@/app/(vault)/actions";
import { dataOf, type Item, sealItem, type Space, type VaultContents } from "@/lib/crypto/vault";
import {
  availableLogins, type Capture, loginFromCapture, openSpaces, readCapture, templateChoices,
} from "@/lib/extension";
import { openTemplates } from "./vault/open-templates";
import { versionUpdate } from "@/lib/versions";
import { lostAccess, type Access } from "@/lib/vault-access";

type Message = { origin: string; id?: string; save?: unknown };
type Port = {
  onMessage: { addListener: (fn: (message: Message) => void) => void };
  onDisconnect: { addListener: (fn: () => void) => void };
  postMessage: (message: unknown) => void;
  disconnect: () => void;
};
type Runtime = { connect?: (id: string, options: { name: string }) => Port };

/** Encrypts here, in the vault tab. `logins` and `spaces` were just checked with the server. */
async function store(
  capture: Capture, origin: string, logins: Item[], spaces: Space[],
): Promise<{ saved: true | "same" } | { error: string }> {
  const now = Date.now();
  const { username, password } = capture;
  if ("id" in capture) {
    const item = logins.find(each => each.id === capture.id);
    const space = spaces.find(each => each.id === item?.spaceId);
    if (!item || !space) return { error: "You can’t change this login." };
    if (item.secret === password) return { saved: "same" };
    const data = { ...dataOf(item), ...versionUpdate(item, password, now), secret: password };
    const { keyVersion, encryptedData } = await sealItem(data, space, item.id);
    const result = await updateItem({ id: item.id, keyVersion, encryptedData, updatedAt: item.updatedAt });
    return result.ok ? { saved: true } : { error: result.error };
  }
  if (logins.some(each => each.spaceId === capture.spaceId && each.username === username && each.secret === password)) {
    return { saved: "same" };
  }
  const space = spaces.find(each => each.id === capture.spaceId);
  if (!space) return { error: "You can’t add passwords to this space." };
  const template = capture.templateId
    ? openTemplates().find(each => each.id === capture.templateId && each.type === "login")
    : undefined;
  if (capture.templateId && !template) return { error: "That template is no longer in Lokso. Reopen the extension." };
  const result = await createItem(await sealItem(loginFromCapture(capture, origin, template, now), space));
  return result.ok ? { saved: true } : { error: result.error };
}

// The DOM event only wakes the bridge. All requests and replies use a private
// browser port to the fixed extension ID, never page events or window messages.
export function listenForExtension(
  userId: string, contents: VaultContents, access: () => Access | null,
  refresh: () => Promise<void>,
) {
  const runtime = (window as Window & { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  if (!runtime?.connect || window.top !== window) return;
  let active: Port | undefined;
  function stop() {
    active?.disconnect();
    active = undefined;
  }
  function connect(event: Event) {
    const name = (event as CustomEvent).detail;
    if (typeof name !== "string" || !/^[a-f0-9-]{36}$/.test(name) || !access()) return;
    stop();
    const port = runtime!.connect!("jegdickfmihlobglamajjoikpbkjbkej", { name });
    active = port;
    port.onDisconnect.addListener(() => {
      if (active === port) active = undefined;
    });
    let offered: string[] | undefined;
    let site: string | undefined;
    async function respond({ origin, id, save }: Message) {
      const capture = save === undefined ? null : readCapture(save);
      const wanted = capture && "id" in capture ? capture.id : id;
      // First a list, then one request from it: fill this login, or save that one.
      if (site && (site !== origin || !offered || (save !== undefined && (!capture || id !== undefined)) ||
          (!capture && !wanted) || (wanted && !offered.includes(wanted)))) return stop();
      if (!site && (id !== undefined || save !== undefined)) return stop();
      const first = !site;
      site = origin;
      // One request only, so a second message cannot start another.
      if (!first) offered = undefined;
      const start = Date.now();
      const fresh = await loadVault();
      if (active !== port) return;
      const previous = access();
      if (!previous || !fresh || fresh.userId !== userId ||
          Date.now() - start >= fresh.access.validFor || lostAccess(previous, fresh.access)) return stop();
      const matches = availableLogins(contents, fresh, origin);
      const spaces = openSpaces(contents, fresh);
      if (first) {
        offered = matches.map(item => item.id);
        port.postMessage({
          choices: matches.map(({ id, name, username, spaceId }) => ({
            id, name, username, canEdit: spaces.some(space => space.id === spaceId),
          })),
          spaces: spaces.map(({ id, name }) => ({ id, name })),
          templates: templateChoices(openTemplates()),
        });
        return;
      }
      if (capture) {
        const result = await store(capture, origin, matches, spaces);
        if (active === port) port.postMessage(result);
        // Last, because new contents end this connection.
        if ("saved" in result && result.saved === true) void refresh();
        return;
      }
      const item = matches.find(item => item.id === id);
      if (!item) return stop();
      port.postMessage({ username: item.username, password: item.secret });
      void recordUse(item.id, "password_copied").catch(() => {});
    }
    port.onMessage.addListener(message => {
      if (active === port) void respond(message).catch(() => { if (active === port) stop(); });
    });
  }
  window.addEventListener("lokso-connect", connect);
  return () => {
    window.removeEventListener("lokso-connect", connect);
    stop();
  };
}
