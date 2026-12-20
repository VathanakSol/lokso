"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { listenForExtension } from "./extension-bridge";
import { checkAccess, loadVault, replaceOldKeyPair } from "@/app/(vault)/actions";
import { lostAccess, type Access } from "@/lib/vault-access";
import { createKeyPair } from "@/lib/crypto/identity";
import {
  openVault,
  type SealedVault,
  type SeenVersions,
  type VaultContents,
} from "@/lib/crypto/vault";
import { isNewVersion } from "@/lib/new-version";
import { getPreferences, setPreferencesOwner } from "@/lib/preferences";

type Vault = { userId: string; accountKey: CryptoKey };
type VaultContextValue = {
  vault: Vault | null;
  /** Decrypted spaces and items, or null until they have loaded. */
  contents: VaultContents | null;
  loadFailed: boolean;
  unlock: (vault: Vault) => void;
  /** Locks every open tab. */
  lock: () => void;
  refresh: () => Promise<void>;
};

const seenKey = (userId: string) => `secret-key-versions:${userId}`;

/** Only version numbers are kept on the device, nothing secret. */
async function openAndRemember(sealed: SealedVault, accountKey: CryptoKey) {
  const name = seenKey(sealed.userId);
  let seen: SeenVersions = {};
  try {
    seen = JSON.parse(localStorage.getItem(name) ?? "{}");
  } catch {
    // Storage is blocked or damaged. The vault still works, without this check.
  }
  const opened = await openVault(sealed, accountKey, seen);
  for (const { id, keyVersion } of opened.spaces) seen[id] = keyVersion;
  try {
    localStorage.setItem(name, JSON.stringify(seen));
  } catch {
    // As above.
  }
  return opened;
}

const VaultContext = createContext<VaultContextValue | null>(null);

const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
const CHANNEL = "secret-key-lock";

/**
 * Keeps the account key and decrypted contents in memory only, so a reload locks the vault.
 * Sits in the root layout so they survive moving from sign-in to the vault.
 */
export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [vault, setVault] = useState<Vault | null>(null);
  const [contents, setContents] = useState<VaultContents | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Goes up on every load, unlock and lock, so a slow load cannot bring back old contents.
  const latest = useRef(0);
  // Cleared the moment the vault locks. A save still running then holds an old `refresh`.
  const current = useRef<Vault | null>(null);
  const access = useRef<Access | null>(null);
  const deadline = useRef(0);
  const checkIdle = useRef<() => void>(() => {});
  const expiry = useRef<number | undefined>(undefined);

  const lockThisTab = useCallback(() => {
    latest.current++;
    current.current = null;
    access.current = null;
    clearTimeout(expiry.current);
    toast.dismiss();
    setPreferencesOwner(null);
    setVault(null);
    setContents(null);
    setLoadFailed(false);
  }, []);

  const rememberAccess = useCallback((next: Access, started: number) => {
    // Limit offline access even if a permission check hangs. Use the server's remaining
    // lifetime, counting from the request start so slow responses never extend access.
    deadline.current = started + Math.min(next.validFor, 90_000);
    const remaining = deadline.current - Date.now();
    if (remaining <= 0) {
      lockThisTab();
      return false;
    }
    access.current = next;
    clearTimeout(expiry.current);
    expiry.current = window.setTimeout(lockThisTab, remaining);
    return true;
  }, [lockThisTab]);

  const unlock = useCallback(
    (next: Vault) => {
      lockThisTab();
      current.current = next;
      setPreferencesOwner(next.userId);
      setVault(next);
    },
    [lockThisTab],
  );

  const lock = useCallback(() => {
    lockThisTab();
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage("lock");
    channel.close();
  }, [lockThisTab]);

  const refresh = useCallback(async () => {
    if (!vault || current.current !== vault) return;
    const request = ++latest.current;
    const started = Date.now();
    try {
      let sealed = await loadVault();
      if (request !== latest.current) return;
      if (sealed?.userId !== vault.userId) return lockThisTab(); // Signed out elsewhere.
      let opened = await openAndRemember(sealed, vault.accountKey);
      if (request !== latest.current) return;
      if (!opened.identity) {
        // Made before sharing existed. Load again after: another tab may have done this first.
        await replaceOldKeyPair(await createKeyPair(vault.accountKey, vault.userId));
        sealed = await loadVault();
        if (request !== latest.current) return;
        if (sealed?.userId !== vault.userId) return lockThisTab();
        opened = await openAndRemember(sealed, vault.accountKey);
      }
      if (request !== latest.current) return;
      if (!rememberAccess(sealed.access, started)) return;
      setContents(opened);
      setLoadFailed(false);
    } catch (error) {
      isNewVersion(error);
      if (request === latest.current) setLoadFailed(true);
    }
  }, [vault, lockThisTab, rememberAccess]);

  useEffect(() => {
    if (!vault) return;
    let lastActive = Date.now();
    const lockIfIdle = () => {
      if (current.current !== vault) return;
      if ((access.current && Date.now() >= deadline.current) ||
          Date.now() - lastActive >= getPreferences().lockMinutes * 60_000) lockThisTab();
    };
    checkIdle.current = lockIfIdle;
    const onActivity = () => {
      // Check first: after the computer sleeps, the timer may not have run yet.
      lockIfIdle();
      lastActive = Date.now();
    };
    const onVisible = () => {
      lockIfIdle();
      if (document.visibilityState === "visible") void refresh();
    };
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = lockThisTab;
    const firstLoad = setTimeout(refresh);
    const timer = setInterval(lockIfIdle, 15_000);
    let checking = false;
    const sessionTimer = setInterval(() => {
      lockIfIdle();
      if (checking || current.current !== vault || !access.current) return;
      checking = true;
      const previous = access.current;
      const started = Date.now();
      void checkAccess(vault.userId, started - lastActive < 60_000)
        .then((next) => {
          if (current.current !== vault || access.current !== previous) return;
          if (!next || lostAccess(previous, next)) return lockThisTab();
          rememberAccess(next, started);
        })
        .catch(isNewVersion) // A failed check cannot extend the existing deadline.
        .finally(() => { checking = false; });
    }, 30_000);
    document.addEventListener("visibilitychange", onVisible);
    for (const event of ACTIVITY) window.addEventListener(event, onActivity, { passive: true });
    return () => {
      channel.close();
      clearTimeout(firstLoad);
      clearInterval(timer);
      clearInterval(sessionTimer);
      document.removeEventListener("visibilitychange", onVisible);
      for (const event of ACTIVITY) window.removeEventListener(event, onActivity);
    };
  }, [vault, refresh, lockThisTab, rememberAccess]);

  useEffect(() => {
    if (!vault || !contents || loadFailed) return;
    return listenForExtension(vault.userId, contents, () => {
      checkIdle.current();
      return current.current === vault ? access.current : null;
    }, refresh);
  }, [vault, contents, loadFailed, refresh]);

  const value = useMemo(
    () => ({ vault, contents, loadFailed, unlock, lock, refresh }),
    [vault, contents, loadFailed, unlock, lock, refresh],
  );
  return <VaultContext value={value}>{children}</VaultContext>;
}

export function useVault() {
  const value = use(VaultContext);
  if (!value) throw new Error("useVault must be used inside VaultProvider");
  return value;
}

/** For screens inside VaultShell, which only renders them once the contents are ready. */
export function useOpenVault() {
  const { vault, contents, refresh } = useVault();
  if (!vault || !contents) throw new Error("The vault is not open");
  return { ...vault, contents, refresh };
}
