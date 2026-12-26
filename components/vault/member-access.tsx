"use client";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Ellipsis, RotateCw, UserPlus } from "lucide-react";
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
export const ROLE_COLORS: Record<Membership["role"], string> = {
  view: "bg-green-100 text-green-800",
  edit: "bg-blue-100 text-blue-700",
  manage: "bg-violet-100 text-violet-800",
};
const key = (row: Membership) => row.userId + ":" + row.spaceId;

export function MemberAccess({ onInvite }: { onInvite: () => void }) {
  const { contents, userId, refresh } = useOpenVault();
  const { reload } = useInbox();
  const [rows, setRows] = useState<Membership[] | "failed" | null>(null);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [spaceId, setSpaceId] = useState("");
  const [role, setRole] = useState("");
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
  const filterSpace = names.has(spaceId) ? spaceId : "";
  const visible = all.filter(row => row.userId !== userId &&
    (!filterSpace || row.spaceId === filterSpace) && (!role || row.role === role) &&
    [row.name, row.email, names.get(row.spaceId)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const eligible = visible.filter(row => !row.expired);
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
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="text-lg font-bold">Members {Array.isArray(rows) && "(" + new Set(visible.map(row => row.userId)).size + ")"}</h2>
          <p className="text-sm text-muted-foreground">Review access across the spaces you manage.</p>
        </div>
        <Button size="icon" variant="ghost" aria-label="Refresh members" title="Refresh" disabled={pending} onClick={reset}>
          <RotateCw aria-hidden />
        </Button>
        <Button onClick={onInvite}><UserPlus aria-hidden /> Invite member</Button>
      </div>
      {rows === "failed" ? <p role="alert">Couldn’t load members. Try refreshing.</p> : !rows ?
        <p role="status">Loading members…</p> : (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_9rem]">
            <Input aria-label="Search members and spaces" placeholder="Search by name, email or space"
              value={query} onChange={event => { setQuery(event.target.value); setSelected([]); }} />
            <Select<string> aria-label="Filter by space" value={filterSpace} options={[["", "All spaces"], ...names]}
              onChange={value => { setSpaceId(value); setSelected([]); }} />
            <Select<string> aria-label="Filter by role" value={role}
              options={[["", "All roles"], ["manage", "Manage"], ["edit", "Edit"], ["view", "View"]]}
              onChange={value => { setRole(value); setSelected([]); }} />
          </div>
          {eligible.length > 0 && <div className={cn("flex flex-wrap items-center gap-2", chosen.length && "rounded-xl bg-secondary p-3")}>
            <Button size="sm" variant="outline"
              onClick={() => setSelected(chosen.length ? [] : eligible.slice(0, 50).map(key))}>
              {chosen.length ? "Clear selection" : eligible.length > 50 ? "Select first 50" : "Select all"}
            </Button>
            {chosen.length > 0 && <span className="mr-auto text-sm" role="status">{chosen.length} selected</span>}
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
          {!visible.length ? (
            <p className="rounded-[14px] border border-dashed p-5 text-center text-sm text-muted-foreground">
              {query.trim() || filterSpace || role ? "No matching members." : "Nobody else has access to your spaces yet."}
            </p>
          ) : (
            <table className="w-full table-fixed text-left text-sm max-md:block">
              <thead className="text-xs text-muted-foreground max-md:sr-only">
                <tr className="border-b">
                  <th className="w-[42%] py-3 pl-12">Member</th>
                  <th>Space</th>
                  <th className="w-44">Permission</th>
                  <th className="w-16 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y max-md:block">
                {visible.map((row, index) => (
                  <tr key={key(row)} className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-2 max-md:py-3">
                    <td className="min-w-0 md:py-3">
                      <div className="flex items-center gap-2">
                        <label className="grid size-9 shrink-0 cursor-pointer place-items-center has-disabled:cursor-default">
                          <input type="checkbox" className="size-4 accent-primary"
                            aria-label={`Select ${row.email} in ${names.get(row.spaceId)}`}
                            disabled={row.expired || (chosen.length >= 50 && !selected.includes(key(row)))}
                            checked={selected.includes(key(row))}
                            onChange={event => setSelected(event.target.checked ? [...selected, key(row)]
                              : selected.filter(value => value !== key(row)))} />
                        </label>
                        <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full font-bold max-sm:hidden", COLORS[index % COLORS.length])}>
                          {initials(row.name)}
                        </span>
                        <div className="min-w-0 pr-2">
                          <strong className="block truncate" title={row.name}>{row.name}</strong>
                          <span className="block truncate text-muted-foreground" title={row.email}>{row.email}</span>
                        </div>
                      </div>
                    </td>
                    <td className="min-w-0 pr-2 max-md:col-span-2 max-md:pl-11">
                      <Link className="block truncate font-semibold hover:text-primary hover:underline"
                        href={"/shared/" + row.spaceId}>{names.get(row.spaceId)}</Link>
                    </td>
                    <td className="max-md:col-span-2 max-md:pl-11">
                      <Badge className={row.expired ? "bg-red-100 text-red-800" : ROLE_COLORS[row.role]}>
                        {row.expired ? "Expired" : actions[row.role]}
                      </Badge>
                      {row.expiresAt !== null && (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {row.expired ? "Ended" : "Ends"}{" "}
                          {new Date(row.expiresAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
                        </span>
                      )}
                    </td>
                    <td className="text-right max-md:col-start-2 max-md:row-start-1">
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" />}
                          aria-label={`Actions for ${row.name} in ${names.get(row.spaceId)}`}>
                          <Ellipsis aria-hidden />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem render={<Link href={"/shared/" + row.spaceId} />}>Manage members</DropdownMenuItem>
                          {!row.expired && (Object.keys(actions) as Action[]).filter(next => next !== row.role).map(next => (
                            <DropdownMenuItem key={next} variant={next === "remove" ? "destructive" : "default"}
                              onClick={() => { setSelected([key(row)]); setAction(next); setOpen(true); }}>
                              {actions[next]}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
