"use client";

import { RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { bulkAccess, loadMemberAccess, type Membership } from "@/app/(vault)/shared/collaboration";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { cn } from "@/lib/utils";
import { COLORS, initials } from "./display";
import { useInbox } from "./notifications";

const actions = {
  view: "Can view",
  edit: "Can edit",
  manage: "Can manage",
  remove: "Remove access",
};
type Action = keyof typeof actions;
const ROLE_COLORS: Record<Membership["role"], string> = {
  view: "bg-muted text-foreground",
  edit: "bg-blue-100 text-blue-700",
  manage: "bg-violet-100 text-violet-800",
};
const key = (row: Membership) => row.userId + ":" + row.spaceId;

export function MemberAccess() {
  const { contents, userId, refresh } = useOpenVault();
  const { reload } = useInbox();
  const [rows, setRows] = useState<Membership[] | "failed" | null>(null);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [action, setAction] = useState<Action>("view");
  const [open, setOpen] = useState(false);
  const { error, pending, run } = useSubmit();
  const managed = contents.spaces.filter(space => space.role === "manage");
  const names = new Map(managed.map(space => [space.id, space.name]));
  const scope = managed.map(space => space.id + ":" + space.keyVersion + ":" + space.memberCount).join(",");
  useEffect(() => {
    if (!scope) return; // Only query memberships for managers.
    let current = true;
    void loadMemberAccess().then(
      data => { if (current) setRows(data ?? "failed"); },
      () => { if (current) setRows("failed"); },
    );
    return () => { current = false; };
  }, [revision, scope]);

  function reset() {
    setSelected([]);
    setOpen(false);
    setRows(null);
    setRevision(value => value + 1);
  }

  if (!managed.length) return null;
  const all = Array.isArray(rows) ? rows.filter(row => names.has(row.spaceId)) : [];
  const visible = all.filter(row => [row.name, row.email, names.get(row.spaceId)]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const groups = new Map<string, Membership[]>();
  for (const row of visible) {
    const list = groups.get(row.userId) ?? [];
    list.push(row);
    groups.set(row.userId, list);
  }
  const mine = all.filter(row => row.userId === userId);
  groups.delete(userId);
  const eligible = visible.filter(row => row.userId !== userId && !row.expired);
  const chosen = eligible.filter(row => selected.includes(key(row)));
  const changes = chosen.filter(row => row.role !== action);

  async function apply() {
    const problem = await bulkAccess(changes.map(({ spaceId, userId, role, since, expiresAt, keyVersion }) =>
      ({ spaceId, userId, role, since, expiresAt, keyVersion })), action);
    if (problem) return problem;
    reset();
    toast.success(action === "remove" ? "Access removed. Change the affected space locks." : "Roles updated");
    await Promise.all([refresh(), reload()]);
  }

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4 rounded-[20px] border bg-card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Member access</h2>
          <p className="text-sm text-muted-foreground">Review access across the spaces you manage.</p>
        </div>
        <Button size="icon" variant="ghost" aria-label="Refresh members" title="Refresh" disabled={pending} onClick={reset}>
          <RotateCw aria-hidden />
        </Button>
      </div>
      {rows === "failed" ? <p role="alert">Couldn’t load members. Try refreshing.</p> : !rows ?
        <p role="status">Loading members…</p> : (
        <>
          <Input aria-label="Search members and spaces" placeholder="Search by name, email or space"
            value={query} onChange={event => { setQuery(event.target.value); setSelected([]); }} />
          {eligible.length > 0 && <div className={cn(
            "flex flex-wrap items-center gap-2 rounded-[14px] px-3.5 py-2.5",
            chosen.length ? "bg-secondary" : "bg-muted",
          )}>
            <Button size="sm" variant="outline"
              onClick={() => setSelected(chosen.length ? [] : eligible.slice(0, 50).map(key))}>
              {chosen.length ? "Clear selection" : eligible.length > 50 ? "Select first 50" : "Select all"}
            </Button>
            <span className="mr-auto text-sm" role="status">{chosen.length} selected</span>
            {chosen.length > 0 && (
              <>
                <Select<Action> aria-label="Bulk action" value={action} onChange={setAction}
                  options={Object.entries(actions) as [Action, string][]} />
                <Dialog open={open} onOpenChange={setOpen}>
                  <DialogTrigger disabled={!changes.length} render={<Button />}>Review changes</DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{actions[action]} · {changes.length} changes</DialogTitle>
                      <DialogDescription>
                        {action === "remove" ? "Access ends immediately. Change each affected space’s lock after removal."
                          : action === "manage" ? "Managers can delete passwords and spaces and change who has access."
                          : "Anyone losing manager access will also lose their private links."}
                      </DialogDescription>
                    </DialogHeader>
                    <ul className="grid gap-3 [overflow-wrap:anywhere]">
                      {changes.map(row => (
                        <li key={key(row)}>
                          <strong>{row.name}</strong> · {row.email}
                          <p>{names.get(row.spaceId)} · Can {row.role} → {actions[action]}</p>
                        </li>
                      ))}
                    </ul>
                    <FormError>{error}</FormError>
                    <DialogFooter>
                      <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                      <Button variant={action === "remove" ? "destructive" : "default"}
                        disabled={pending || !changes.length} onClick={() => run(apply)}>
                        {pending ? "Saving…" : "Confirm changes"}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </>
            )}
          </div>}
          {!groups.size && (
            <p className="rounded-[14px] border border-dashed p-5 text-center text-sm text-muted-foreground">
              {query.trim() ? "No matching members." : "Nobody else has access to your spaces yet."}
            </p>
          )}
          <ul className="grid grid-cols-1 gap-3">
            {[...groups].map(([id, entries], index) => (
              <li key={id} className="min-w-0 rounded-2xl border p-3.5 sm:p-4">
                <div className="flex items-center gap-3">
                  <span aria-hidden className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                    COLORS[index % COLORS.length],
                  )}>
                    {initials(entries[0].name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-bold [overflow-wrap:anywhere]">{entries[0].name}</h3>
                    <p className="truncate text-[13px] text-muted-foreground" title={entries[0].email}>{entries[0].email}</p>
                  </div>
                  <span className="shrink-0 text-[13px] text-muted-foreground">
                    {entries.length} {entries.length === 1 ? "space" : "spaces"}
                  </span>
                </div>
                <ul className="mt-3 border-t pt-1.5">
                  {entries.map(row => (
                    <li key={key(row)} className="flex min-h-10 items-center gap-3 text-sm">
                      <label className="flex size-10 shrink-0 cursor-pointer items-center justify-center has-disabled:cursor-default">
                        <input type="checkbox" className="size-4 accent-primary"
                          aria-label={`Select ${row.email} in ${names.get(row.spaceId)}`}
                          disabled={row.expired || (chosen.length >= 50 && !selected.includes(key(row)))}
                          checked={selected.includes(key(row))}
                          onChange={event => setSelected(event.target.checked ? [...selected, key(row)]
                            : selected.filter(value => value !== key(row)))} />
                      </label>
                      <Link className="min-w-0 flex-1 truncate font-semibold hover:text-primary hover:underline"
                        href={"/shared/" + row.spaceId}>{names.get(row.spaceId)}</Link>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 max-sm:max-w-[50%]">
                        {row.expiresAt !== null && (
                          <span className="text-[13px] text-muted-foreground">
                            {row.expired ? "Ended" : "Ends"}{" "}
                            {new Date(row.expiresAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
                          </span>
                        )}
                        <Badge className={row.expired ? "bg-red-100 text-red-800" : ROLE_COLORS[row.role]}>
                          {row.expired ? "Expired" : actions[row.role]}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {mine.length > 0 && (
            <div className="border-t pt-4">
              <h3 className="text-sm font-semibold">
                You manage {mine.length} {mine.length === 1 ? "space" : "spaces"}
              </h3>
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {mine.map(row => (
                  <li key={key(row)} className="max-w-full">
                    <Link href={"/shared/" + row.spaceId}
                      className="block truncate rounded-full bg-muted px-3.5 py-2 text-[13px] font-semibold outline-none hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                      {names.get(row.spaceId)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
