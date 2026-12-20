import type { ItemData } from "./items.ts";

export const HISTORY_LIMIT = 5;

export function versionUpdate(item: ItemData, secret: string, now: number) {
  const { secretChangedAt, versions } = item;
  if (secret === item.secret) return { secretChangedAt, versions };
  // A server that only had an SSH key has no old password to keep.
  if (!item.secret) return { secretChangedAt: now, versions };
  return {
    secretChangedAt: now,
    versions: [{ secret: item.secret, changedAt: secretChangedAt }, ...(versions ?? [])]
      .slice(0, HISTORY_LIMIT),
  };
}

const CLOCK_ALLOWANCE = 10 * 60_000;

/**
 * Whether everything that lets someone in was clearly changed after `time`. Any doubt means no,
 * because a wrong yes hides a password that someone who left still knows.
 */
export function changedSince(item: ItemData & { updatedAt: number }, time: number) {
  const { secret, secretChangedAt, keyChangedAt, versions, updatedAt } = item;
  const key = item.details?.sshKey;
  // These have no dates of their own.
  if (item.totpKey || item.customFields?.length || !(secret || key)) return false;
  // The person who left could have saved a date in the future. The server sets `updatedAt`.
  const isLater = (date = 0) => date > time && date <= updatedAt + CLOCK_ALLOWANCE;
  // An old password can be put back.
  const known = versions?.some((each) => each.secret === secret && each.changedAt <= time);
  return (!secret || (isLater(secretChangedAt) && !known)) && (!key || isLater(keyChangedAt));
}

type Tick = { done: boolean; at: number };

/** A tick by hand counts until the item is changed again. Then the change decides. */
export function isDone(item: ItemData & { updatedAt: number }, time: number, tick?: Tick) {
  if (tick?.done) return true;
  const lastChange = Math.max(item.secretChangedAt, item.keyChangedAt ?? 0);
  return changedSince(item, time) && !(tick && tick.at >= lastChange);
}

export function validVersions(versions: ItemData["versions"]) {
  return versions === undefined || (Array.isArray(versions) && versions.length <= HISTORY_LIMIT &&
    versions.every(entry => typeof entry?.secret === "string" && entry.secret.length > 0 &&
      Number.isFinite(entry.changedAt)));
}

// Compare calendar dates in the user's time zone, including days with a daylight-saving change.
export function daysUntil(expires: string, today: Date) {
  const midnight = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return (Date.parse(expires) - midnight) / 86400000;
}

export function reminders<T extends ItemData>(items: T[], today: Date) {
  return items.flatMap(item => {
    const date = item.details?.expires;
    if (!date) return [];
    const days = daysUntil(date, today);
    if (!(days <= 30)) return [];
    const message = days < 0 ? "Expired" : days === 0 ? "Expires today"
      : days === 1 ? "Expires tomorrow" : `Expires in ${days} days`;
    return [{ item, date, days, message }];
  }).sort((a, b) => a.days - b.days);
}
