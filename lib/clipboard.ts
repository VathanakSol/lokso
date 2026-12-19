import { getPreferences } from "./preferences";

const CLEAR_AFTER = 30_000;
let cancelPending: (() => void) | undefined;

/** For the message after copying. */
export const clearNote = () =>
  getPreferences().clearClipboard
    ? "We’ll clear it from your clipboard after 30 seconds if this page is open."
    : "It stays in your clipboard until you copy something else.";

/**
 * Copies a secret, then empties the clipboard after 30 seconds unless that is turned off. Browsers only allow that while
 * the page is in front, so if the user is elsewhere it happens when they come back.
 */
export async function copySecret(secret: string) {
  await navigator.clipboard.writeText(secret);
  cancelPending?.();
  if (!getPreferences().clearClipboard) return;

  const clear = () => {
    navigator.clipboard.writeText("").then(
      () => cancelPending?.(),
      () => window.addEventListener("focus", clear, { once: true }),
    );
  };
  const timer = setTimeout(clear, CLEAR_AFTER);
  cancelPending = () => {
    clearTimeout(timer);
    window.removeEventListener("focus", clear);
    cancelPending = undefined;
  };
}
