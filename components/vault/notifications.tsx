"use client";

import { Bell, Link2 } from "lucide-react";
import Link from "next/link";
import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { loadInbox, requestAccess, resolveRequest, type Inbox } from "@/app/(vault)/shared/collaboration";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { lastBackup, needsBackup } from "@/lib/backups";
import { useReminders } from "./expiration";
import { copyText } from "./safety-code";
import { useAlerts } from "./security-alerts";

const InboxContext = createContext<{
  inbox: Inbox | null;
  failed: boolean;
  reload: () => Promise<void>;
}>({ inbox: null, failed: false, reload: async () => {} });
export const useInbox = () => use(InboxContext);

export function InboxProvider({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  const reload = useCallback(async () => {
    if (!active) return;
    const current = ++version.current;
    const next = await loadInbox().catch(() => null);
    if (current !== version.current) return;
    setFailed(!next);
    setInbox(next);
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const refresh = () => { if (!document.hidden) void reload(); };
    const first = setTimeout(refresh);
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      version.current = 0;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, reload]);
  return <InboxContext value={{ inbox, failed, reload }}>{children}</InboxContext>;
}

export function RequestLink({ id }: { id: string }) {
  return (
    <Button variant="outline" onClick={() =>
      copyText(window.location.origin + "/shared/" + id, "Request link copied. It doesn’t grant access.")}>
      <Link2 aria-hidden /> Copy request link
    </Button>
  );
}

export function ResolveButton({ id, action }: { id: string; action: "decline" | "dismiss" | "cancel" }) {
  const { pending, run, error } = useSubmit();
  const { reload } = useInbox();
  return (
    <div>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(async () => {
        const problem = await resolveRequest(id, action);
        await reload();
        if (problem) return problem;
        toast.success(action === "decline" ? "Request declined" : action === "cancel" ? "Request cancelled" : "Dismissed");
      })}>
        {action === "decline" ? "Decline" : action === "cancel" ? "Cancel request" : "Dismiss"}
      </Button>
      <FormError>{error}</FormError>
    </div>
  );
}

export function RequestAccess({ id }: { id: string }) {
  const { inbox, reload, failed } = useInbox();
  const { contents, refresh } = useOpenVault();
  const { pending, run, error } = useSubmit();
  const [role, setRole] = useState<"view" | "edit">("view");
  const existing = inbox?.sent.find(row => row.spaceId === id);
  if (contents.pending.some(row => row.spaceId === id)) {
    return <Link href="/shared" className="text-primary">Check the sender’s safety code under Shared</Link>;
  }
  return (
    <section className="grid gap-4 rounded-[20px] border bg-card p-5 sm:p-6">
      <h1 className="text-2xl font-extrabold">Request space access</h1>
      {existing ? (
        <>
          <p>{existing.status === "approved" ? "Access granted" : `Request to ${existing.role} · ${existing.status}`}</p>
          {existing.status === "approved" && <Button onClick={refresh}>Refresh vault</Button>}
          <ResolveButton id={existing.id} action={existing.status === "pending" ? "cancel" : "dismiss"} />
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            A manager must approve access. Only request a space link you recognize.
          </p>
          <Select<"view" | "edit"> aria-label="Requested access" value={role} onChange={setRole}
            options={[["view", "Can view"], ["edit", "Can edit"]]} />
          <Button disabled={pending || !inbox} onClick={() => run(async () => {
            const problem = await requestAccess(id, role);
            await reload();
            if (problem) return problem;
            toast.success("Request sent");
          })}>Request access</Button>
        </>
      )}
      {failed && <Button variant="outline" onClick={reload}>Retry loading requests</Button>}
      <FormError>{error}</FormError>
    </section>
  );
}

/** Spaces with passwords that this person manages and nobody backed up lately. */
export function useBackupsDue() {
  const { inbox } = useInbox();
  const { contents } = useOpenVault();
  const [now] = useState(() => Date.now());
  return (inbox?.backups ?? []).flatMap(row => {
    const space = contents.spaces.find(each => each.id === row.spaceId);
    return space && needsBackup(row, now) && contents.items.some(item => item.spaceId === row.spaceId)
      ? [{ id: row.spaceId, name: space.name, message: lastBackup(row, now) }] : [];
  });
}

export function Notifications() {
  const { contents, refresh } = useOpenVault();
  const { alerts, failing } = useAlerts();
  const { inbox, failed, reload } = useInbox();
  const due = useReminders(contents.items);
  const backups = useBackupsDue();
  const resets = inbox?.phoneResets ?? 0;
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const names = new Map(contents.spaces.map(space => [space.id, space.name]));
  const locks = contents.spaces.filter(space => space.role === "manage" && space.needsNewKey);
  const count = alerts.length + contents.pending.length + due.length + locks.length + backups.length + resets +
    (inbox?.received.length ?? 0) + (inbox?.sent.length ?? 0);
  return (
    <Dialog open={open} onOpenChange={next => { setOpen(next); if (next) void reload(); }}>
      <DialogTrigger render={<Button variant="outline" size="icon" className="relative" />}
        aria-label={`Notifications (${count})`} title="Notifications">
        <Bell className="notification-bell" aria-hidden />
        {count > 0 && <span className="absolute -top-2 -right-2 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
          {count > 99 ? "99+" : count}
        </span>}
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Notifications</DialogTitle>
          <DialogDescription>Access requests, security alerts and reminders.</DialogDescription>
        </DialogHeader>
        {failed && <Button variant="outline" onClick={reload}>Couldn’t load requests. Retry</Button>}
        {failing && <p role="alert">Security alerts may be out of date.</p>}
        {inbox && !count && !failing && <p role="status">You’re all caught up.</p>}
        <div className="grid grid-cols-1 gap-4 [overflow-wrap:anywhere]">
          {inbox?.received.map(row => (
            <Link key={row.id} href={names.has(row.spaceId) ? "/shared/" + row.spaceId : "/shared"}
              onClick={close} className="font-semibold hover:underline">
              {row.name} requested {row.role} access · {names.get(row.spaceId) ?? "Shared space"} → Review
            </Link>
          ))}
          {inbox?.sent.map(row => (
            <div key={row.id} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-[1_1_12rem]">
                <strong>{names.get(row.spaceId) ?? "Space …" + row.spaceId.slice(-8)}</strong>
                <p>{row.status === "approved" ? "Access granted" : `Request to ${row.role} · ${row.status}`} · {new Date(row.createdAt).toLocaleDateString()}</p>
                {row.status === "approved" && (
                  <Link className="text-primary hover:underline" href="/shared"
                    onClick={() => { close(); void refresh(); }}>Open Shared</Link>
                )}
              </div>
              <ResolveButton id={row.id} action={row.status === "pending" ? "cancel" : "dismiss"} />
            </div>
          ))}
          {contents.pending.length > 0 && (
            <Link href="/shared" onClick={close} className="font-semibold text-primary">
              Check shared spaces waiting for verification ({contents.pending.length})
            </Link>
          )}
          {locks.map(space => (
            <Link key={space.id} href={"/shared/" + space.id} onClick={close} className="font-semibold text-primary">
              Change the lock for {space.name}
            </Link>
          ))}
          {resets > 0 && <Link href="/security" onClick={close} className="font-semibold text-primary">
            {resets === 1 ? "A teammate" : `${resets} teammates`} lost their phone. Check who it is
          </Link>}
          {backups.map(space => (
            <Link key={space.id} href="/security?tab=settings#backups" onClick={close} className="hover:underline">
              Back up {space.name} · {space.message}
            </Link>
          ))}
          {alerts.length > 0 && <Link href="/security" onClick={close} className="font-semibold text-primary">
            Review security alerts ({alerts.length})
          </Link>}
          {due.map(({ item, message, date }) => (
            <Link key={item.id} href={"/items/" + item.id} onClick={close} className="hover:underline">
              {message} · {item.name} · {date}
            </Link>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
