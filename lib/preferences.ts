// Safety settings for this browser. Kept on the device on purpose: the server must not be able to
// keep someone's vault open longer or leave passwords in their clipboard.
import { useSyncExternalStore } from "react";

export const LOCK_MINUTES = [5, 15, 30, 60];
export type Preferences = { lockMinutes: number; clearClipboard: boolean };

let owner: string | null = null;
/** Whose settings to use. Null while nobody has the vault open: the safe defaults. */
export function setPreferencesOwner(userId: string | null) {
  owner = userId;
}

const keyFor = (userId: string) => `secret-key-preferences:${userId}`;
const CHANGED = "secret-key-preferences-changed";
const DEFAULTS: Preferences = { lockMinutes: 15, clearClipboard: true };

const read = () => {
  try {
    return owner && localStorage.getItem(keyFor(owner));
  } catch {
    return null; // Storage is blocked: use the safe defaults.
  }
};

function parse(text: string | null): Preferences {
  try {
    const saved = JSON.parse(text ?? "{}") as Partial<Preferences>;
    return {
      lockMinutes: LOCK_MINUTES.includes(saved.lockMinutes!)
        ? saved.lockMinutes!
        : DEFAULTS.lockMinutes,
      clearClipboard: saved.clearClipboard !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

export const getPreferences = () => parse(read());

/** False if this browser does not allow saving. */
export function setPreferences(change: Partial<Preferences>) {
  if (!owner) return false;
  try {
    localStorage.setItem(keyFor(owner), JSON.stringify({ ...getPreferences(), ...change }));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export const usePreferences = () => parse(useSyncExternalStore(subscribe, read, () => null));
