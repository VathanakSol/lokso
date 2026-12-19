"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { loadSessions, signOutSessions } from "@/app/(vault)/security/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useVault } from "@/components/vault-provider";

type Device = NonNullable<Awaited<ReturnType<typeof loadSessions>>>[number];

const date = (at: number) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function ActiveSessions() {
  const { lock } = useVault();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [target, setTarget] = useState<Device | "others" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);

  const reload = useCallback(async () => {
    const id = ++request.current;
    try {
      const rows = await loadSessions();
      if (id !== request.current) return;
      if (!rows) return lock();
      setDevices(rows);
      setFailed(false);
    } catch {
      if (id === request.current) setFailed(true);
    }
  }, [lock]);

  useEffect(() => {
    const first = setTimeout(reload);
    const refresh = () => {
      if (!document.hidden) void reload();
    };
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request.current++;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  async function confirm() {
    if (!target || busy) return;
    const id = target === "others" ? target : target.id;
    if (!id) return;
    setBusy(true);
    try {
      const ended = await signOutSessions(id);
      setTarget(null);
      if (ended) {
        setDevices((rows) => rows?.filter((row) =>
          target === "others" ? row.current : row.id !== id) ?? null);
        toast.success(target === "others" ? "Other sessions signed out" : "Session signed out");
      } else {
        toast.info("The session list changed. Please check again.");
      }
      await reload();
    } catch {
      toast.error("Couldn’t confirm sign-out. Refresh the list and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid grid-cols-1 gap-3 rounded-[20px] border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[19px] font-bold">Active sessions</h2>
        <Button variant="link" size="sm" disabled={busy} onClick={reload}>Refresh</Button>
      </div>
      {failed ? (
        <p role="alert" className="text-sm">Couldn’t update your sessions. Try refreshing.</p>
      ) : !devices ? (
        <p role="status" className="text-sm text-muted-foreground">Checking sessions…</p>
      ) : (
        <>
          <ul className="divide-y">
            {devices.map((row, index) => (
              <li key={row.id ?? index} className="grid gap-1 py-3 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-[15px] break-words">{row.device}</strong>
                  {row.current ? (
                    <span className="text-sm font-semibold text-primary">This session</span>
                  ) : row.id ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      aria-label={`Sign out ${row.device} started ${date(row.created)}`}
                      onClick={() => setTarget(row)}
                    >
                      Sign out
                    </Button>
                  ) : null}
                </div>
                <p className="text-[13px] text-muted-foreground">Signed in {date(row.created)}</p>
                {row.seen && (
                  <p className="text-[13px] text-muted-foreground">Last active {date(row.seen)}</p>
                )}
              </li>
            ))}
          </ul>
          {devices.some((row) => !row.current) && (
            <Button variant="outline" disabled={busy} onClick={() => setTarget("others")}>
              Sign out all other sessions
            </Button>
          )}
        </>
      )}
      <Dialog open={!!target} onOpenChange={(open) => !open && !busy && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{target === "others" ? "Sign out all other sessions?" : "Sign out this session?"}</DialogTitle>
            <DialogDescription>
              {target && target !== "others" && `${target.device} · ${date(target.created)}. `}
              You’ll stay signed in here. Other signed-out browsers will need to sign in again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy} />}>Cancel</DialogClose>
            <Button variant="destructive" disabled={busy} onClick={confirm}>
              {busy ? "Signing out…" : "Sign out"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
