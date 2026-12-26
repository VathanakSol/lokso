"use client";

import {
  KeyRound,
  Link2,
  LockKeyhole,
  LogIn,
  type LucideIcon,
  ShieldAlert,
  ShieldX,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { loadAlerts } from "@/app/(vault)/security/actions";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import {
  type Alert,
  alertAdvice,
  type AlertData,
  alertText,
  dismiss,
  groupAlerts,
  parseSeen,
  rememberMine,
  type Seen,
} from "@/lib/alerts";
import { cn } from "@/lib/utils";

type AlertsValue = { alerts: Alert[]; failing: boolean; onDismiss: (alert: Alert) => void };
const AlertsContext = createContext<AlertsValue>({ alerts: [], failing: false, onDismiss: () => {} });
export const useAlerts = () => use(AlertsContext);

const CHANGED = "secret-key-alerts-changed";
// Used when the browser blocks storage. Alerts then come back after a reload.
const memory = new Map<string, string>();
const keyFor = (userId: string) => `secret-key-alerts:${userId}`;

function read(userId: string) {
  try {
    return localStorage.getItem(keyFor(userId)) ?? memory.get(userId) ?? null;
  } catch {
    return memory.get(userId) ?? null;
  }
}

/** Only event ids and a time, nothing secret. */
function save(userId: string, seen: Seen) {
  const text = JSON.stringify(seen);
  memory.set(userId, text);
  try {
    localStorage.setItem(keyFor(userId), text);
  } catch {
    // Kept in memory above.
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Looks for alerts while the vault is open, for the menu and the screens that list them. */
export function AlertsProvider({
  userId,
  open,
  children,
}: {
  userId: string;
  open: boolean;
  children: React.ReactNode;
}) {
  const [data, setData] = useState<AlertData | null>(null);
  const text = useSyncExternalStore(subscribe, () => read(userId), () => null);
  const [failures, setFailures] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    if (!open) return;
    const load = async () => {
      if (document.hidden) return;
      const id = ++request.current;
      try {
        const { failedUntil, guessedUntil } = parseSeen(read(userId));
        const next = await loadAlerts({ failedUntil, guessedUntil });
        if (id !== request.current) return;
        if (!next) throw new Error("Signed out");
        const seen = parseSeen(read(userId));
        const remembered = rememberMine(seen, next);
        if (remembered !== seen) save(userId, remembered);
        setData(next);
        setFailures(0);
      } catch {
        // Keeps what it had. The next try is a minute away.
        if (id === request.current) setFailures((count) => count + 1);
      }
    };
    const first = setTimeout(load);
    const timer = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [userId, open]);

  const onDismiss = useCallback(
    (alert: Alert) => data && save(userId, dismiss(parseSeen(read(userId)), alert, data)),
    [userId, data],
  );
  const value = useMemo(
    () => ({
      alerts: open && data ? groupAlerts(data, parseSeen(text)) : [],
      failing: open && failures >= 2,
      onDismiss,
    }),
    [open, data, text, failures, onDismiss],
  );
  return <AlertsContext value={value}>{children}</AlertsContext>;
}

const ICONS: Record<string, LucideIcon> = {
  signed_in: LogIn,
  sign_in_unfinished: TriangleAlert,
  account_recovered: KeyRound,
  password_changed: LockKeyhole,
  phone_changed: Smartphone,
  backup_code_used: KeyRound,
  backup_codes_renewed: KeyRound,
  phone_reset_asked: Smartphone,
  phone_reset_approved: Smartphone,
  phone_reset_used: Smartphone,
  link_opened: Link2,
  failed: ShieldX,
  guessed: ShieldX,
};
const FEW_TIMES = 3;

/** When an alert happened, newest first, with the rest behind a button so a long list stays calm. */
function AlertTimes({
  times,
  last,
}: {
  times: { id: string; at: number; device: string | null }[];
  last: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sorted = [...times].sort((a, b) => b.at - a.at);
  const shown = open ? sorted : sorted.slice(0, FEW_TIMES);
  const hidden = sorted.length - shown.length;
  return (
    <div className="mt-2.5">
      <ul
        aria-label="When it happened"
        className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-muted/40 text-[13px]"
      >
        {shown.map(({ id, at, device }) => {
          const date = new Date(at);
          return (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
              <time dateTime={date.toISOString()} className="font-medium tabular-nums text-foreground">
                {last ? "Last time: " : ""}
                {date.toLocaleDateString(undefined, { dateStyle: "medium" })}
                <span className="text-muted-foreground">
                  {" · "}
                  {date.toLocaleTimeString(undefined, { timeStyle: "short" })}
                </span>
              </time>
              {device ? (
                <span className="ml-auto rounded-md bg-card px-2 py-0.5 text-xs text-muted-foreground">
                  {device}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {sorted.length > FEW_TIMES ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="mt-1.5 text-[13px] font-semibold text-primary hover:underline"
        >
          {open ? "Show fewer" : `Show ${hidden} more`}
        </button>
      ) : null}
    </div>
  );
}

/** Nobody got into the account with these, or it is often the owner. The rest are red. */
const CALMER = ["signed_in", "link_opened", "failed", "guessed"];

export function SecurityAlerts() {
  const { contents } = useOpenVault();
  const { alerts, failing, onDismiss } = useAlerts();
  // Without this, not being able to look would seem the same as nothing to see.
  const warning = failing ? (
    <p role="alert" className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm">
      We couldn’t check for security alerts. Check your connection.
    </p>
  ) : null;
  if (!alerts.length) return warning;
  return (
    <section
      data-testid="alerts"
      aria-label="Please check"
      className="rounded-[20px] overflow-hidden border-[1.5px] border-red-200 bg-card"
    >
      <div className="flex items-center gap-3 border-b border-red-100 bg-red-50 px-5 py-4 sm:px-6">
        <ShieldAlert aria-hidden className="size-6 shrink-0 text-red-700" />
        <h2 className="text-[19px] font-bold">Was this you?</h2>
      </div>
      {warning ? <div className="px-5 pt-4 sm:px-6">{warning}</div> : null}
      <ul className="divide-y px-5 sm:px-6">
        {alerts.map((alert) => {
          const item = contents.items.find((each) => each.id === alert.itemId);
          const text = alertText(alert, item?.name ?? "a password that’s gone");
          const times = alert.events.length ? alert.events : [{ id: "last", at: alert.last, device: null }];
          const seenOnly = ["failed", "guessed", "link_opened", "sign_in_unfinished"];
          const Icon = ICONS[alert.action] ?? TriangleAlert;
          return (
            <li
              key={alert.key}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 gap-y-3 py-5 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-10 items-center justify-center rounded-xl",
                  CALMER.includes(alert.action)
                    ? "bg-amber-100 text-amber-800"
                    : "bg-red-100 text-red-800",
                )}
              >
                <Icon className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[15px] leading-snug font-semibold break-words">{text}</p>
                <AlertTimes times={times} last={!alert.events.length} />
                <p className="mt-2.5 max-w-[70ch] text-sm leading-relaxed text-muted-foreground">
                  {alertAdvice(alert.action)}{" "}
                  <Link
                    href={
                      alert.action === "link_opened"
                        ? item
                          ? `/shared/${item.spaceId}`
                          : "/shared"
                        : "/account"
                    }
                    className="font-semibold whitespace-nowrap text-primary hover:underline"
                  >
                    {alert.action === "link_opened" ? "Open sharing" : "Open your account"}
                  </Link>
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="col-start-2 justify-self-start sm:col-start-3"
                onClick={() => onDismiss(alert)}
              >
                {seenOnly.includes(alert.action)
                  ? "OK, I’ve seen it"
                  : alert.count === 1
                    ? "Yes, it was me"
                    : "Yes, all of these were me"}
                <span className="sr-only">: {text}</span>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
