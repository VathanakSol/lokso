"use client";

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
      className="rounded-[20px] border-[1.5px] border-red-200 bg-card p-5 sm:p-6"
    >
      {warning}
      <h2 className="text-[19px] font-bold">Was this you?</h2>
      <ul className="mt-2 divide-y">
        {alerts.map((alert) => {
          const item = contents.items.find((each) => each.id === alert.itemId);
          const text = alertText(alert, item?.name ?? "a password that’s gone");
          const times = alert.events.length ? alert.events : [{ id: "last", at: alert.last, device: null }];
          const seenOnly = ["failed", "guessed", "link_opened", "sign_in_unfinished"];
          return (
            <li key={alert.key} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-[1_1_14rem]">
                <p className="text-[15px] font-semibold break-words">{text}</p>
                <ul
                  tabIndex={times.length > 4 ? 0 : undefined}
                  aria-label={times.length > 4 ? "When it happened" : undefined}
                  className="max-h-24 overflow-y-auto text-[13px] text-muted-foreground"
                >
                  {times.map(({ id, at, device }) => (
                    <li key={id}>
                      {alert.events.length ? "" : "Last time: "}
                      <time dateTime={new Date(at).toISOString()}>
                        {new Date(at).toLocaleString(undefined, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </time>
                      {device ? ` · ${device}` : ""}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-sm text-muted-foreground">
                  {alertAdvice(alert.action)}{" "}
                  <Link
                    href={
                      alert.action === "link_opened"
                        ? item
                          ? `/shared/${item.spaceId}`
                          : "/shared"
                        : "/account"
                    }
                    className="font-semibold text-primary hover:underline"
                  >
                    {alert.action === "link_opened" ? "Open sharing" : "Open your account"}
                  </Link>
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => onDismiss(alert)}>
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
