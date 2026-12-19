"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  type ActivityEvent,
  type ActivityPage,
  loadActivity,
} from "@/app/(vault)/security/actions";
import { useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { type ActivityKind, describe, isWarning, toCsv } from "@/lib/activity";
import { cn } from "@/lib/utils";
import { initials } from "./display";

const FILTERS: [ActivityKind, string][] = [
  ["everything", "Everything"],
  ["copied", "Copied"],
  ["viewed", "Viewed"],
  ["changed", "Changed"],
  ["signIns", "Sign-ins"],
];
const MAX_REPORT_PAGES = 100;

const cursor = (events: ActivityEvent[]) => {
  const last = events.at(-1);
  return last ? { at: last.at, id: last.id } : null;
};

export function ActivityLog() {
  const { userId, contents } = useOpenVault();
  const [kind, setKind] = useState<ActivityKind>("everything");
  const [thisWeek, setThisWeek] = useState(true);
  const [page, setPage] = useState<ActivityPage | "failed" | null>(null);
  const { error, pending, run } = useSubmit();
  // Changes with every filter, so a slow answer for the old one is ignored.
  const request = useRef(0);

  const load = useCallback(() => {
    const mine = ++request.current;
    loadActivity({ kind, thisWeek, after: null }).then(
      (result) => mine === request.current && setPage(result ?? "failed"),
      () => mine === request.current && setPage("failed"),
    );
  }, [kind, thisWeek]);
  useEffect(load, [load]);

  const itemNames = new Map(contents.items.map((item) => [item.id, item.name]));
  const spaceNames = new Map(contents.spaces.map((space) => [space.id, space.name]));
  const sentence = (event: ActivityEvent) =>
    describe(event.action, {
      actor: event.actor ?? (event.actorId ? "Someone who left" : null),
      isMe: event.actorId === userId,
      subject: event.subjectId === userId ? "you" : (event.subject ?? "someone"),
      item: itemNames.get(event.itemId ?? "") ?? "a password that’s gone",
      space: spaceNames.get(event.spaceId ?? "") ?? "a space",
    });

  async function more(shown: ActivityPage) {
    const mine = request.current;
    const next = await loadActivity({ kind, thisWeek, after: cursor(shown.events) });
    if (!next) return "We couldn’t load more. Please try again.";
    if (mine !== request.current) return;
    setPage({ events: [...shown.events, ...next.events], more: next.more });
  }

  async function download() {
    const events: ActivityEvent[] = [];
    let cut = false;
    for (let pages = 0; ; pages++) {
      if (pages === MAX_REPORT_PAGES) {
        cut = true;
        break;
      }
      const next = await loadActivity({ kind, thisWeek, after: cursor(events) });
      if (!next) return "We couldn’t make the report. Please try again.";
      events.push(...next.events);
      if (!next.more) break;
    }
    const csv = toCsv([
      ["Time (UTC)", "Who", "What happened", "Recorded by"],
      ...events.map((event) => {
        const { who, what } = sentence(event);
        const by = event.source === "client" ? "Their browser" : "Server";
        return [new Date(event.at).toISOString(), who, what, by];
      }),
    ]);
    // The mark at the start makes Excel read names in any language correctly.
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `lokso-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success("Report downloaded", {
      description: cut
        ? `It has the latest ${events.length} events. Older ones are left out.`
        : "It has names of people and entries, but no passwords.",
    });
  }

  const choose = (change: () => void) => {
    setPage(null);
    change();
  };

  return (
    <section className="rounded-[20px] border bg-card p-5 sm:p-6">
      <div className="mb-2 grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[19px] font-bold">
            {thisWeek ? "What happened this week" : "All activity"}
          </h2>
          <Button
            variant="link"
            className="h-auto p-0 text-sm"
            disabled={pending || !page || page === "failed"}
            onClick={() => run(download)}
          >
            Download report
          </Button>
        </div>
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([each, label]) => (
            <Button
              key={each}
              variant="outline"
              size="sm"
              aria-pressed={each === kind}
              className="aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
              onClick={() => each !== kind && choose(() => setKind(each))}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {page === "failed" ? (
        <div className="grid justify-items-start gap-3 py-3">
          <p role="alert">We couldn’t load the activity. Check your connection.</p>
          <Button variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      ) : !page ? (
        <p role="status" className="py-3 text-muted-foreground">
          Loading…
        </p>
      ) : page.events.length ? (
        <ul data-testid="activity">
          {page.events.map((event) => {
            const { who, what } = sentence(event);
            const warning = isWarning(event.action);
            return (
              <li
                key={event.id}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-b py-2.5 last:border-b-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
              >
                <span
                  aria-hidden
                  className={cn(
                    "row-span-2 flex size-8.5 items-center justify-center self-start rounded-full text-xs font-bold sm:row-span-1 sm:self-center",
                    warning ? "bg-red-100 text-red-800" : "bg-secondary text-secondary-foreground",
                  )}
                >
                  {warning ? "!" : initials(event.actor ?? who)}
                </span>
                <p
                  className={cn(
                    "min-w-0 text-sm leading-snug break-words",
                    warning && "text-red-800",
                  )}
                >
                  <strong>{who}</strong> {what}
                </p>
                <time
                  dateTime={new Date(event.at).toISOString()}
                  className="text-[13px] text-muted-foreground sm:text-right"
                >
                  {new Date(event.at).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: thisWeek ? undefined : "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-3 text-muted-foreground">Nothing here.</p>
      )}
      <p className="mt-3 text-[13px] text-muted-foreground">
        Copying and looking are reported by each person’s browser, so some may be missing.
      </p>
      {error ? (
        <p role="alert" className="pt-3 text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
      <div className="mt-3.5 flex flex-wrap gap-4">
        {page && page !== "failed" && page.more ? (
          <Button
            variant="link"
            className="h-auto p-0 text-sm"
            disabled={pending}
            onClick={() => run(() => more(page))}
          >
            Show more
          </Button>
        ) : null}
        <Button
          variant="link"
          className="h-auto p-0 text-sm"
          onClick={() => choose(() => setThisWeek(!thisWeek))}
        >
          {thisWeek ? "See all activity" : "Only this week"}
        </Button>
      </div>
    </section>
  );
}
