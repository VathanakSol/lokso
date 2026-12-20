// When to remind someone to back up a space they manage. The server knows when a backup was last
// asked for, not whether the file was kept.

export const BACKUP_EVERY_DAYS = 30;
const DAY = 24 * 60 * 60_000;

export type BackupRow = { spaceId: string; createdAt: number; last: number | null };

/** "today", "yesterday" or "45 days ago". */
export function daysAgo(time: number, now: number) {
  const days = Math.max(0, Math.floor((now - time) / DAY));
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

export const lastBackup = ({ last }: BackupRow, now: number) =>
  last === null ? "Never backed up" : `Last backup: ${daysAgo(last, now)}`;

/** A new space gets the same time before the first reminder. */
export const needsBackup = ({ last, createdAt }: BackupRow, now: number) =>
  now - (last ?? createdAt) > BACKUP_EVERY_DAYS * DAY;
