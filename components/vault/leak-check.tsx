"use client";

import { LoaderCircle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FormError } from "@/components/auth/form-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Item } from "@/lib/crypto/vault";
import { canCheckLeak, findLeaks } from "@/lib/leaks";
import { plural } from "./health-panel";

/** An edited item counts as not checked yet. */
const versionOf = (item: Item) => `${item.id}:${item.updatedAt}`;

/** Asks an outside service, so it runs only when someone clicks. Results are not kept. */
export function useLeakCheck(items: Item[]) {
  const [seen, setSeen] = useState<Map<string, number> | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "failed">("idle");
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  const checkable = items.filter(canCheckLeak);
  const leaked = checkable.filter((item) => seen?.get(versionOf(item)));
  const unchecked = seen ? checkable.filter((item) => !seen.has(versionOf(item))).length : 0;

  async function check() {
    const mine = new AbortController();
    request.current?.abort();
    request.current = mine;
    setState("checking");
    try {
      const leaks = await findLeaks(checkable, mine.signal);
      if (mine.signal.aborted) return;
      setSeen(new Map(checkable.map((item) => [versionOf(item), leaks.get(item.secret) ?? 0])));
      setState("idle");
    } catch {
      // Stopped by leaving the page: ready to start again when they come back.
      setState(mine.signal.aborted ? "idle" : "failed");
    }
  }
  return { seen, state, checkable, leaked, unchecked, check };
}

/** `skipped`: some entries can't be opened here, so they can't be checked. */
export function LeakCheck({
  seen,
  state,
  checkable,
  leaked,
  unchecked,
  check,
  skipped,
}: ReturnType<typeof useLeakCheck> & { skipped: boolean }) {
  return (
    <section id="leak-check" className="grid scroll-mt-6 grid-cols-1 gap-4 rounded-[20px] border bg-card p-5 sm:p-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck aria-hidden className="text-primary" /> Leaked password check</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Check for known leaks using Have I Been Pwned, an external service.
        </p>
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-semibold text-primary">How this works</summary>
          <p className="mt-2 max-w-prose text-muted-foreground">
            Your browser sends only a small part of a scrambled copy of each password, never
            the password itself. The service can see your internet address and the address of this vault.
          </p>
        </details>
      </div>
      <div role="status" className="grid gap-3 empty:hidden">
        {seen && state !== "checking" ? (
          <>
            {leaked.length ? (
              <p className="text-sm">
                <strong>
                  {plural(leaked.length, "entry has a leaked password.", "entries have leaked passwords.")}
                </strong>{" "}
                Change each one on the site or system itself, then here.
              </p>
            ) : state !== "failed" && checkable.length > unchecked ? (
              <p className="rounded-2xl bg-green-50 p-4 text-sm font-semibold text-green-800">
                None of the passwords we checked are in a known leak.
              </p>
            ) : null}
            {unchecked ? (
              <p className="text-sm text-muted-foreground">
                {plural(unchecked, "entry is", "entries are")} new or changed. Check again to include{" "}
                {unchecked === 1 ? "it" : "them"}.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
      {leaked.length && state !== "checking" ? (
        <ul className="grid gap-2.5">
          {leaked.map((item) => (
            <li key={item.id} className="flex items-center gap-3 rounded-2xl bg-red-50 p-4">
              <div className="min-w-0 flex-1">
                <strong className="text-[15px] [overflow-wrap:anywhere]">{item.name}</strong>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Seen {plural(seen?.get(versionOf(item)) ?? 0, "time", "times")} in leaks
                </p>
              </div>
              <Link
                href={`/items/${item.id}`}
                className={buttonVariants({ variant: "outline", className: "h-10" })}
              >
                Open<span className="sr-only"> {item.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <FormError>
        {state === "failed"
          ? "We couldn’t finish the check, so some passwords may not have been checked. Please try again."
          : null}
      </FormError>
      <Button
        variant="outline"
        className="h-10 sm:justify-self-start"
        disabled={state === "checking" || !checkable.length}
        onClick={check}
      >
        {state === "checking" && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
        {state === "checking" ? "Checking…" : seen ? "Check again" : "Check for leaks"}
      </Button>
      <p className="text-[13px] text-muted-foreground">
        {checkable.length ? "" : "Add a password first. "}
        Only the main password of each entry is checked, not custom fields, API keys or anything in
        Trash.
        {skipped ? " Some entries can’t be opened here, so they can’t be checked." : ""}
      </p>
    </section>
  );
}
