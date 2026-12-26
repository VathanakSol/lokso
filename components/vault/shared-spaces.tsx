"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SpaceActions, type SpaceAction } from "./space-actions";
import { ArrowRight, Ellipsis, Folder, Mail, Pencil, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { removeMember } from "@/app/(vault)/shared/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import type { PendingShare } from "@/lib/crypto/vault";
import { cn } from "@/lib/utils";
import { COLORS, peopleIn } from "./display";
import { MemberAccess, ROLE_COLORS } from "./member-access";
import { NewSpaceDialog } from "./new-space-dialog";
import { ConfirmPersonDialog, MySafetyCode, type Teammate } from "./safety-code";

export function SharedSpaces() {
  const { contents, refresh } = useOpenVault();
  const { spaces, pending } = contents;
  const [checking, setChecking] = useState<Teammate | null>(null);

  const [action, setAction] = useState<SpaceAction | null>(null);
  const [tab, setTab] = useState<string>(pending.length ? "invitations" : "spaces");
  const canInvite = spaces.some(space => space.role === "manage");
  const tabs = [
    { value: "spaces", label: "Spaces", icon: Folder, count: spaces.length },
    { value: "members", label: "Members", icon: Users, count: null },
    { value: "invitations", label: "Invitations", icon: Mail, count: pending.length },
  ];

  return (
    <div className="grid grid-cols-1 gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid gap-1.5">
          <h1 className="text-3xl font-extrabold tracking-tight">Shared</h1>
          <p className="text-muted-foreground">Manage your spaces, members and permissions.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {contents.identity && (
            <Dialog>
              <DialogTrigger render={<Button variant="outline" />}>
                <ShieldCheck aria-hidden /> Safety code
              </DialogTrigger>
              <DialogContent><MySafetyCode modal /></DialogContent>
            </Dialog>
          )}
          <NewSpaceDialog primary />
        </div>
      </header>
      <Tabs value={tab} onValueChange={value => setTab(String(value))} className="min-w-0 gap-5">
        <TabsList variant="line" aria-label="Sharing" className="relative w-full justify-start gap-0 border-b group-data-horizontal/tabs:h-12">
          {tabs.map(({ value, label, icon: Icon, count }) => (
            <TabsTrigger key={value} value={value}
              className="gap-1 px-1 text-xs font-semibold after:hidden data-active:text-primary sm:flex-none sm:gap-2 sm:px-5 sm:text-sm">
              <Icon aria-hidden className="max-sm:hidden" /> {label}
              {count !== null && <span className="rounded-full bg-secondary px-1.5 text-xs text-secondary-foreground">{count}</span>}
            </TabsTrigger>
          ))}
          <BaseTabs.Indicator className="absolute bottom-0 left-0 h-0.5 w-[var(--active-tab-width)] translate-x-[var(--active-tab-left)] rounded-full bg-primary motion-safe:transition-[translate,width] motion-safe:duration-[180ms]" />
        </TabsList>
        <TabsContent value="spaces">
          {spaces.length ? (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {spaces.map((space, index) => {
                const total = contents.items.filter(item => item.spaceId === space.id).length;
                const manager = space.role === "manage";
                const href = `/passwords?space=${space.id}`;
                return (
                  <li key={space.id} className="space-card grid min-w-0 grid-cols-1 gap-5 rounded-[20px] border bg-card p-4 hover:shadow-sm sm:p-5">
                    <div className="flex items-center gap-3">
                      <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", COLORS[index % COLORS.length])}>
                        <Folder aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-lg font-bold" title={space.name}>
                          <Link href={`/shared/${space.id}`} className="hover:text-primary">{space.name}</Link>
                        </h2>
                        <p className="text-sm text-muted-foreground">{total} {total === 1 ? "item" : "items"}</p>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger aria-label={`Actions for ${space.name}`} render={<Button size="icon" variant="ghost" />}>
                          <Ellipsis aria-hidden />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem render={<Link href={href} />}><Folder /> Open space</DropdownMenuItem>
                          <DropdownMenuItem render={<Link href={`/shared/${space.id}`} />}>
                            <Users /> {manager ? "Manage members" : "View members"}
                          </DropdownMenuItem>
                          {manager && (
                            <>
                              <DropdownMenuItem onClick={() => setAction({ kind: "invite", id: space.id })}><UserPlus /> Invite member</DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setAction({ kind: "rename", id: space.id })}><Pencil /> Rename space</DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onClick={() => setAction({ kind: "delete", id: space.id })}><Trash2 /> Delete space</DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <Link href={`/shared/${space.id}`} className="flex items-center gap-2 text-muted-foreground hover:text-primary">
                        <Users aria-hidden className="size-4" /> {peopleIn(space)}
                      </Link>
                      <Badge className={cn("capitalize", ROLE_COLORS[space.role])}><span className="sr-only">Your role </span>{space.role}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm font-semibold text-primary">
                      {manager ? (
                        <Button variant="link" className="h-9 p-0 text-sm" onClick={() => setAction({ kind: "invite", id: space.id })}>
                          <UserPlus aria-hidden /> Invite member
                        </Button>
                      ) : <Link href={`/shared/${space.id}`}>View members</Link>}
                      <Link href={href} className="flex items-center gap-1 hover:underline">Open <ArrowRight aria-hidden className="size-4" /></Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <p>No spaces yet. Make one, then choose who can see it.</p>}
        </TabsContent>
        <TabsContent value="members">
          {canInvite ? <MemberAccess onInvite={() => setAction({ kind: "invite", id: "" })} /> : (
            <p>Open a space to view its members. Only managers can change access.</p>
          )}
        </TabsContent>
        <TabsContent value="invitations">
          <section className="grid grid-cols-1 gap-4 rounded-[20px] border bg-card p-5">
            <h2 className="text-lg font-bold">Waiting for you</h2>
            {pending.length ? (
              <ul className="grid grid-cols-1 gap-4">
                {pending.map(share => (
                  <Pending key={share.spaceId} share={share} onOpen={() => setChecking(share.sender)} />
                ))}
              </ul>
            ) : <p className="text-muted-foreground">No pending invitations.</p>}
          </section>
        </TabsContent>
      </Tabs>
      {action && <SpaceActions action={action} close={() => setAction(null)} />}
      <ConfirmPersonDialog
        person={checking}
        onClose={() => setChecking(null)}
        onConfirmed={async () => {
          await refresh();
          setTab("spaces");
          toast.success("You can now open the shared passwords");
        }}
      />
    </div>
  );
}

function Pending({ share, onOpen }: { share: PendingShare; onOpen: () => void }) {
  const { userId, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const { sender, spaceId, role } = share;
  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 basis-52 grow [overflow-wrap:anywhere]">
          <strong>{sender.name}</strong> shared a space with you.
          <span className="block text-[13px] text-muted-foreground">
            {sender.email} · You can {role}
          </span>
        </p>
        <Button className="h-10" onClick={onOpen}>
          Open
        </Button>
        <Button
          variant="outline"
          className="h-10"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await removeMember(spaceId, userId);
              if (!result.ok) return result.error;
              await refresh();
            })
          }
        >
          No thanks
        </Button>
      </div>
      <FormError>{error}</FormError>
    </li>
  );
}
