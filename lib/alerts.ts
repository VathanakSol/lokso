// Things on someone's own account that they should check, shared by the server and the browser.

export const ALERT_ACTIONS = [
  "signed_in",
  "account_recovered",
  "password_changed",
  "phone_changed",
  "backup_code_used",
  "backup_codes_renewed",
  "phone_reset_asked",
  "phone_reset_used",
];
export const ALERT_DAYS = 30;
/** Failed tries are counted up to this many. */
export const MOST_TRIES = 1000;
/** Fewer than this is most likely the owner mistyping. They are still in the activity log. */
const FEWEST_TRIES = 3;

export type AlertEvent = {
  id: string;
  at: number;
  action: string;
  itemId: string | null;
  /** Such as "Chrome on Windows". Only known while that session lasts. */
  device: string | null;
  /** The sign-in that started this browser's own session. */
  mine: boolean;
};
type Tries = { count: number; last: number };
export type AlertData = {
  events: AlertEvent[];
  /** Wrong passwords and codes since the last dismissal. Counted, so they cannot push out events. */
  failed: Tries;
  /** Wrong master passwords from a browser that was already signed in. */
  guessed: Tries;
};
export type Alert = {
  key: string;
  action: string;
  itemId: string | null;
  count: number;
  last: number;
  /** Every time it happened, so one that was not the owner stands out. */
  events: AlertEvent[];
};

/**
 * What was dismissed in this browser. Kept on the device on purpose: if the server kept it, someone
 * who got in could dismiss the alert about themselves before the owner saw it.
 */
export type Seen = { ids: string[]; failedUntil: number; guessedUntil: number };

export function parseSeen(text: string | null): Seen {
  let saved: Partial<Seen> | null = null;
  try {
    saved = JSON.parse(text ?? "{}") as Partial<Seen> | null;
  } catch {
    // Damaged: show everything again.
  }
  const time = (value: unknown) => (Number.isSafeInteger(value) ? (value as number) : 0);
  return {
    ids: Array.isArray(saved?.ids) ? saved.ids.filter((id) => typeof id === "string") : [],
    failedUntil: time(saved?.failedUntil),
    guessedUntil: time(saved?.guessedUntil),
  };
}

/** One alert for each kind of event, and for each item with an opened link. Newest first. */
export function groupAlerts({ events, failed, guessed }: AlertData, seen: Seen): Alert[] {
  const known = new Set(seen.ids);
  const groups = new Map<string, Alert>();
  for (const event of events) {
    if (event.mine || known.has(event.id)) continue;
    const { action, itemId, at } = event;
    const key = `${action}:${itemId ?? ""}`;
    const group = groups.get(key) ?? { key, action, itemId, count: 0, last: 0, events: [] };
    group.count++;
    group.last = Math.max(group.last, at);
    group.events.push(event);
    groups.set(key, group);
  }
  const addTries = (action: string, { count, last }: Tries, until: number) => {
    if (count < FEWEST_TRIES || last <= until) return;
    groups.set(action, { key: action, action, itemId: null, count, last, events: [] });
  };
  addTries("failed", failed, seen.failedUntil);
  addTries("guessed", guessed, seen.guessedUntil);
  return [...groups.values()].sort((a, b) => b.last - a.last);
}

/** Forgets events the server no longer sends, so the list stays short. */
export const dismiss = (seen: Seen, alert: Alert, { events }: AlertData): Seen => ({
  ids: [
    ...seen.ids.filter((id) => events.some((event) => event.id === id)),
    ...alert.events.map((event) => event.id),
  ],
  failedUntil: alert.action === "failed" ? alert.last : seen.failedUntil,
  guessedUntil: alert.action === "guessed" ? alert.last : seen.guessedUntil,
});

/** Remembers this browser's own sign-in, because a later session can no longer tell it was this one. */
export function rememberMine(seen: Seen, { events }: AlertData): Seen {
  const added = events.filter((event) => event.mine && !seen.ids.includes(event.id));
  return added.length ? { ...seen, ids: [...seen.ids, ...added.map((event) => event.id)] } : seen;
}

export function alertText({ action, count }: Alert, item: string) {
  const times =
    count === 1 ? "" : count >= MOST_TRIES ? ` ${MOST_TRIES} times or more` : ` ${count} times`;
  const texts: Record<string, string> = {
    signed_in: `Someone signed in to your account from another session${times}`,
    sign_in_unfinished: `Someone had your master password or recovery key right, but didn’t finish signing in${times}`,
    account_recovered: `Your recovery key was used to get into your account${times}`,
    password_changed: `Your master password was changed${times}`,
    phone_changed: `A new phone was connected to your account${times}`,
    backup_code_used: count === 1 ? "A backup code was used" : `${count} backup codes were used`,
    backup_codes_renewed: `New backup codes were made${times}`,
    phone_reset_asked: `Someone with your master password asked to replace your phone${times}`,
    phone_reset_approved: `An admin approved replacing your phone${times}`,
    phone_reset_used: `Your phone was replaced with a reset code${times}`,
    link_opened: `Your private link to ${item} was opened${times}`,
    failed: `Someone tried and failed to get into your account${times}`,
    guessed: `A wrong master password was entered${times} in a browser signed in to your account`,
  };
  return texts[action] ?? "Something happened on your account";
}

/** What to do if it was not them. A new master password alone does not undo all of these. */
export function alertAdvice(action: string) {
  if (action === "link_opened") {
    return "Not expected? Cancel the link under Shared, then change this password on the site itself.";
  }
  if (action === "failed") {
    return "They didn’t get in. If your master password is used anywhere else, change it.";
  }
  if (action === "phone_reset_asked" || action === "phone_reset_approved") {
    return "Not you? Change your master password now. That also stops the request. If you can’t, ask your admin to stop it.";
  }
  if (["account_recovered", "phone_changed", "phone_reset_used", "backup_codes_renewed", "backup_code_used"].includes(action)) {
    return "Not you? Change your master password, connect your phone again and make new backup codes. Then change the passwords in your vault.";
  }
  if (action === "sign_in_unfinished") return "Not you? Change your master password now. If they may have your recovery key, use Forgot password? instead: that makes a new key too.";
  return "Not you? Change your master password, which signs out every other device. Then change the passwords in your vault.";
}
