import { loadVault, recordUse } from "@/app/(vault)/actions";
import type { VaultContents } from "@/lib/crypto/vault";
import { availableLogins } from "@/lib/extension";
import { lostAccess, type Access } from "@/lib/vault-access";

type Port = {
  onMessage: { addListener: (fn: (message: { origin: string; id?: string }) => void) => void };
  onDisconnect: { addListener: (fn: () => void) => void };
  postMessage: (message: unknown) => void;
  disconnect: () => void;
};
type Runtime = { connect?: (id: string, options: { name: string }) => Port };

// The DOM event only wakes the bridge. All requests and replies use a private
// browser port to the fixed extension ID, never page events or window messages.
export function listenForExtension(
  userId: string, contents: VaultContents, access: () => Access | null,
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
    async function respond({ origin, id }: { origin: string; id?: string }) {
      if (site && (site !== origin || !id || !offered?.includes(id))) return stop();
      if (!site && id !== undefined) return stop();
      site = origin;
      const start = Date.now();
      const fresh = await loadVault();
      if (active !== port) return;
      const previous = access();
      if (!previous || !fresh || fresh.userId !== userId ||
          Date.now() - start >= fresh.access.validFor || lostAccess(previous, fresh.access)) return stop();
      const matches = availableLogins(contents, fresh, origin);
      if (!id) {
        offered = matches.map(item => item.id);
        port.postMessage({ choices: matches.map(({ id, name, username }) => ({ id, name, username })) });
        return;
      }
      const item = matches.find(item => item.id === id);
      if (!item) return stop();
      offered = [];
      port.postMessage({ username: item.username, password: item.secret });
      void recordUse(id, "password_copied").catch(() => {});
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
