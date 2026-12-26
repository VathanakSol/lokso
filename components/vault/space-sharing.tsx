"use client";

import { Ellipsis, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { changeTrash } from "@/app/(vault)/actions";
import {
  addMember,
  changeRole,
  loadSharing,
  removeMember,
  replaceSpaceKey,
  type Sharing,
} from "@/app/(vault)/shared/actions";
import { Field, FormError, useSubmit } from "@/components/auth/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { findContact } from "@/lib/crypto/identity";
import { type Role, sealSpaceKeyFor, sealWithNewKey, type Space } from "@/lib/crypto/vault";
import { sharingTab } from "@/lib/sharing-tab";
import { cn } from "@/lib/utils";
import { COLORS, initials } from "./display";
import { DeleteSpace } from "./delete-space";
import type { Incoming } from "@/app/(vault)/shared/collaboration";
import { RequestAccess, RequestLink, ResolveButton, useInbox } from "./notifications";
import { PrivateLinks } from "./private-links";
import { ConfirmPersonDialog, type Teammate } from "./safety-code";

type Member = Sharing["members"][number];

const ROLES: Record<Role, string> = {
  view: "See and copy passwords.",
  edit: "Also add and change passwords.",
  manage: "Also delete and choose who has access.",
};

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });

function RoleSelect({
  label,
  value,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: Role;
  onChange: (role: Role) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select<Role>
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={(Object.keys(ROLES) as Role[]).map((role) => [role, `Can ${role}`])}
      className={cn("h-10", className)}
    />
  );
}

export function SpaceSharing({ id, itemId }: { id: string; itemId: string | null }) {
  const { contents } = useOpenVault();
  const space = contents.spaces.find((each) => each.id === id);
  if (!space) {
    return (
      <div className="grid justify-items-start gap-4">
        <RequestAccess id={id} />
        <Link href="/shared" className={buttonVariants({ variant: "outline" })}>
          Back to Shared
        </Link>
      </div>
    );
  }
  return <OpenSpace space={space} itemId={itemId} />;
}

function AccessSkeleton({ tab, count }: { tab: ReturnType<typeof sharingTab>; count: number }) {
  return (
    <div role="status" className="grid grid-cols-1 gap-5 motion-reduce:**:animate-none">
      <span className="sr-only">Loading access details…</span>
      {tab && (
        <div aria-hidden className="flex h-11 items-center gap-8 border-b px-4">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-24" />
        </div>
      )}
      <div aria-hidden className="grid grid-cols-1 gap-4 rounded-[20px] border bg-card p-5 sm:p-6.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid min-w-0 flex-[1_1_20rem] gap-2">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
          {tab === "people" && <Skeleton className="h-11 w-32 rounded-xl" />}
        </div>
        {tab === "links" ? (
          <>
            <Skeleton className="mt-4 h-12 rounded-xl" />
            <div className="grid gap-5 sm:grid-cols-2">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
            <Skeleton className="h-11 rounded-xl sm:w-44 sm:justify-self-end" />
          </>
        ) : (
          <>
            <div className="flex gap-2">
              <Skeleton className="h-8 w-16 rounded-lg" />
              <Skeleton className="h-8 w-24 rounded-lg" />
              <Skeleton className="h-8 w-20 rounded-lg" />
            </div>
            <div className="divide-y">
              {Array.from({ length: Math.max(1, Math.min(count, 5)) }, (_, index) => (
                <div key={index} className="flex items-center gap-3.5 py-3">
                  <Skeleton className="size-11 shrink-0 rounded-full" />
                  <div className="grid flex-1 gap-2">
                    <Skeleton className={index % 2 ? "h-4 w-24" : "h-4 w-32"} />
                    <Skeleton className="h-3 w-4/5 max-w-48" />
                  </div>
                  <Skeleton className="hidden h-10 w-28 rounded-xl sm:block" />
                </div>
              ))}
            </div>
            <div className="border-t pt-4">
              <Skeleton className="h-4 w-44 max-w-full" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function OpenSpace({ space, itemId }: { space: Space; itemId: string | null }) {
  const { contents } = useOpenVault();
  const [sharing, setSharing] = useState<Sharing | "failed" | null>(null);
  const items = contents.items.filter((item) => item.spaceId === space.id);
  const tab = sharingTab(space.role, items, itemId);

  const reload = useCallback(
    () => loadSharing(space.id).then(
      result => setSharing(result ?? "failed"),
      () => setSharing("failed"),
    ),
    [space.id],
  );
  useEffect(() => {
    void reload();
  }, [reload, space.keyVersion, space.role, space.memberCount, space.needsNewKey]);

  return (
    <div className="mx-auto grid w-full max-w-[880px] grid-cols-1 gap-5">
      <div className="grid justify-items-start gap-2.5">
        <Link href="/shared" className="text-sm font-semibold text-primary hover:underline">
          ← Shared
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Manage access</h1>
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          {space.name} · {items.length} {items.length === 1 ? "password" : "passwords"}
        </p>
      </div>
      {sharing === "failed" ? (
        <div className="grid justify-items-start gap-4">
          <p role="alert">We couldn’t load who can see this. Check your connection.</p>
          <Button variant="outline" onClick={() => { setSharing(null); void reload(); }}>
            Try again
          </Button>
        </div>
      ) : sharing ? (
        tab ? (
          <>
            {space.needsNewKey && <NewKeyNotice space={space} members={sharing.members} />}
            <Tabs defaultValue={tab} className="min-w-0 gap-5">
              <TabsList variant="line" aria-label="Manage access" className="w-full justify-start border-b group-data-horizontal/tabs:h-11">
                <TabsTrigger value="people" className="sm:flex-none sm:px-4">
                  People ({sharing.members.length})
                </TabsTrigger>
                <TabsTrigger value="links" className="sm:flex-none sm:px-4">Private links</TabsTrigger>
              </TabsList>
              <TabsContent value="people" keepMounted>
                <Members space={space} sharing={sharing} reload={reload} />
              </TabsContent>
              <TabsContent value="links" keepMounted>
                <PrivateLinks
                  items={items}
                  firstItemId={itemId}
                  links={sharing.links}
                  reload={reload}
                />
              </TabsContent>
            </Tabs>
          </>
        ) : (
          <Members space={space} sharing={sharing} reload={reload} />
        )
      ) : (
        <AccessSkeleton tab={tab} count={space.memberCount} />
      )}
      {sharing && sharing !== "failed" && tab && <DeleteSpace space={space} />}
    </div>
  );
}

/** Gives a space a new key, so someone who left cannot open anything saved from now on. */
function useNewKey(space: Space, members: Member[]) {
  const { userId, accountKey, contents, refresh } = useOpenVault();
  const staying = (without?: string) =>
    members.filter((each) => each.id !== userId && each.id !== without && !each.expired);
  const unconfirmed = (without?: string) =>
    staying(without).filter((each) => !findContact(contents.contacts, each));
  const broken = contents.unreadableItems.filter((item) => item.spaceId === space.id);

  async function replace(without?: string): Promise<string | void> {
    if (!contents.identity) return "Please reload the page and try again.";
    if (broken.length) return "Some passwords here couldn’t be opened. Delete them first.";
    const people = staying(without).map((each) => findContact(contents.contacts, each));
    if (people.some((each) => !each)) return "Please check everyone’s safety code first.";
    const sealed = await sealWithNewKey(
      space,
      [...contents.items, ...contents.trash].filter((item) => item.spaceId === space.id),
      // The keys that were checked, not the ones the server sent just now.
      people.filter((each) => each !== undefined),
      contents.identity,
      accountKey,
    );
    const result = await replaceSpaceKey(sealed);
    await refresh();
    if (!result.ok) return result.error;
  }
  return { staying, unconfirmed, broken, replace };
}

function Members({
  space,
  sharing,
  reload,
}: {
  space: Space;
  sharing: Sharing;
  reload: () => Promise<void>;
}) {
  const { userId, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [filter, setFilter] = useState<Role | "expired" | "all">("all");
  const [removing, setRemoving] = useState<Member | null>(null);
  const manages = space.role === "manage";
  const { inbox } = useInbox();
  const requests = inbox?.received.filter(row => row.spaceId === space.id) ?? [];
  const groups = [
    ["all", "All"],
    ["manage", "Managers"],
    ["edit", "Editors"],
    ["view", "Viewers"],
    ["expired", "Expired"],
  ] as const;
  const groupOf = (member: Member) => member.expired ? "expired" : member.role;
  const selected = sharing.members.some((member) => groupOf(member) === filter) ? filter : "all";

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4 rounded-[20px] border bg-card p-5 sm:p-6.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">People with access</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Members with active access can use every password in this space.
          </p>
        </div>
        {manages && <div className="flex flex-wrap gap-2">
          <RequestLink id={space.id} />
          <AddPerson space={space} sharing={sharing} reload={reload} />
        </div>}
      </div>
      {manages && requests.length > 0 && (
        <section className="grid gap-3 rounded-xl bg-muted p-4">
          <h3 className="font-semibold">Access requests ({requests.length})</h3>
          {requests.map(request => (
            <div key={request.id} className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-[1_1_14rem] [overflow-wrap:anywhere]">
                <strong>{request.name}</strong> · Can {request.role}
                <p className="text-sm text-muted-foreground">{request.email}</p>
              </div>
              <AddPerson space={space} sharing={sharing} reload={reload} request={request} />
              <ResolveButton id={request.id} action="decline" />
            </div>
          ))}
        </section>
      )}
      <div role="group" aria-label="Filter members by access" className="flex flex-wrap gap-2">
        {groups.map(([key, label]) => {
          const count = sharing.members.filter((member) => key === "all" || groupOf(member) === key).length;
          return count ? (
            <Button
              key={key}
              size="sm"
              variant={selected === key ? "secondary" : "outline"}
              aria-pressed={selected === key}
              onClick={() => setFilter(key)}
            >
              {label} ({count})
            </Button>
          ) : null;
        })}
      </div>
      <ul>
        {sharing.members.map((member, index) => {
          if (selected !== "all" && groupOf(member) !== selected) return null;
          const me = member.id === userId;
          return (
            <li
              key={member.id}
              className="flex flex-wrap items-center gap-3.5 border-b py-3 last:border-b-0"
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                  COLORS[index % COLORS.length],
                )}
              >
                {initials(member.name)}
              </span>
              <div className="min-w-[min(10rem,70%)] flex-1">
                <p className="text-[15px] font-bold break-words">
                  {member.name}
                  {me ? " (you)" : ""}
                  {member.isOwner && !member.expired && (
                    <Badge variant="secondary" className="ml-2 align-middle">Owner</Badge>
                  )}
                </p>
                <p className="text-[13px] break-words text-muted-foreground">
                  {member.email}
                  {member.expiresAt
                    ? ` · access ${member.expired ? "ended" : "ends"} ${day(member.expiresAt)}`
                    : ""}
                </p>
              </div>
              {manages && !member.expired ? (
                <RoleSelect
                  label={`What ${member.name} can do`}
                  value={member.role}
                  disabled={pending}
                  onChange={(role) =>
                    void run(async () => {
                      const result = await changeRole(space.id, member.id, role);
                      if (!result.ok) return result.error;
                      toast.success("Access updated");
                      await Promise.all([reload(), me ? refresh() : null]);
                    })
                  }
                />
              ) : (
                <span className="text-sm text-muted-foreground">
                  {member.expired ? "No access" : `Can ${member.role}`}
                </span>
              )}
              {(manages || me) && sharing.members.length > 1 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={pending}
                    aria-label={me ? "Your access options" : `Access options for ${member.name}`}
                    render={<Button variant="ghost" size="icon" />}
                  >
                    <Ellipsis aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-auto">
                    <DropdownMenuItem variant="destructive" onClick={() => setRemoving(member)}>
                      {me ? "Leave space" : "Remove access"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </li>
          );
        })}
      </ul>
      <FormError>{error}</FormError>
      <details className="border-t pt-4">
        <summary className="cursor-pointer text-sm font-semibold">Understanding permissions</summary>
        <dl className="mt-3 grid gap-2.5 sm:grid-cols-3">
          {Object.entries(ROLES).map(([role, help]) => (
            <div key={role} className="rounded-[14px] bg-background p-3.5">
              <dt className="text-sm font-bold">Can {role}</dt>
              <dd className="mt-1 text-[13px] leading-snug text-muted-foreground">{help}</dd>
            </div>
          ))}
        </dl>
      </details>
      <RemoveDialog
        space={space}
        members={sharing.members}
        member={removing}
        onClose={() => setRemoving(null)}
        reload={reload}
      />
    </section>
  );
}

function AddPerson(props: { space: Space; sharing: Sharing; reload: () => Promise<void>; request?: Incoming }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        {props.request ? "Review" : <><Plus aria-hidden /> Add people</>}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{props.request ? "Approve access to" : "Add people to"} {props.space.name}</DialogTitle>
          <DialogDescription>Share every password in this space, including previous versions, with a teammate.</DialogDescription>
        </DialogHeader>
        <AddPersonForm {...props} onAdded={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

export function AddPersonForm({
  onAdded,
  request,
  space,
  sharing,
  reload,
}: {
  onAdded: () => void;
  request?: Incoming;
  space: Space;
  sharing: Sharing;
  reload?: () => Promise<void>;
}) {
  const { contents, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const { reload: reloadInbox } = useInbox();
  const [who, setWho] = useState(request?.email ?? "");
  const [role, setRole] = useState<Role>(request?.role ?? "view");
  const [expires, setExpires] = useState(false);
  const [until, setUntil] = useState("");
  const [checking, setChecking] = useState<Teammate | null>(null);
  const id = useId();
  const inside = new Set(sharing.members.filter((each) => !each.expired).map((each) => each.id));

  async function add(person: Teammate, publicKey: string): Promise<string | void> {
    if (!contents.identity) return "Please reload the page and try again.";
    const result = await addMember({
      requestId: request?.id,
      spaceId: space.id,
      userId: person.id,
      role,
      // The end of that day, where the user is.
      expiresAt: until && role !== "manage" ? new Date(`${until}T23:59:59`).getTime() : null,
      keyVersion: space.keyVersion,
      wrappedKey: await sealSpaceKeyFor({ id: person.id, publicKey }, space, contents.identity),
    });
    if (!result.ok) {
      void refresh();
      return result.error;
    }
    onAdded();
    toast.success(request ? "Access approved" : "Space shared");
    await Promise.all([reload?.(), refresh(), reloadInbox()]);
  }

  async function submit() {
    const text = who.trim().toLowerCase();
    const found = sharing.team.filter(
      (each) => request ? each.id === request.userId && each.email === request.email :
        each.email === text || each.name.toLowerCase() === text,
    );
    if (found.length > 1) return "More than one person has that name. Please enter their email.";
    if (!found.length) {
      return "We couldn’t find them. If they don’t have an account yet, an admin can invite them from the Account page.";
    }
    const [person] = found;
    if (inside.has(person.id)) return `${person.name} can already see this space.`;
    const contact = findContact(contents.contacts, person);
    if (contact) return add(person, contact.publicKey);
    setChecking(person);
  }

  return (
    <>
      <form
        className="grid grid-cols-1 gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run(submit);
        }}
      >
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor={`${id}-who`} className="font-semibold">
            Name or email
          </label>
          <Input
            id={`${id}-who`}
            list={`${id}-team`}
            placeholder="Add people by name or email"
            autoComplete="off"
            maxLength={254}
            required
            readOnly={!!request}
            value={who}
            onChange={(event) => setWho(event.target.value)}
          />
          <datalist id={`${id}-team`}>
            {sharing.team
              .filter((each) => !inside.has(each.id))
              .map((each) => (
                <option key={each.id} value={each.email}>
                  {each.name}
                </option>
              ))}
          </datalist>
        </div>
        <div className="grid gap-2">
          <span className="font-semibold">Permission</span>
          <RoleSelect label="Permission" disabled={!!request} value={role} onChange={setRole} className="h-12 w-full" />
          <p className="text-muted-foreground">{ROLES[role]}</p>
        </div>
        {role !== "manage" && (
          <div className="grid gap-3">
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={expires}
                onChange={(event) => {
                  setExpires(event.target.checked);
                  setUntil("");
                }}
              />
              Set an expiration date
            </label>
            {expires && (
              <Field
                label="Access ends"
                type="date"
                required
                value={until}
                onChange={(event) => setUntil(event.target.value)}
              />
            )}
          </div>
        )}
        <FormError>{error}</FormError>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : request ? "Approve request" : "Add people"}
          </Button>
        </DialogFooter>
      </form>
      <ConfirmPersonDialog
        person={checking}
        onClose={() => setChecking(null)}
        onConfirmed={(person) => add(person, person.publicKey)}
      />
    </>
  );
}

function NewKeyNotice({ space, members }: { space: Space; members: Member[] }) {
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const { staying, unconfirmed, broken, replace } = useNewKey(space, members);
  const [checking, setChecking] = useState<Teammate | null>(null);
  const toCheck = unconfirmed();
  const activeBroken = broken.filter(item => !item.trashed);
  return (
    <div className="grid justify-items-start gap-3 rounded-[14px] bg-amber-50 p-4 text-sm">
      <p>
        <strong>This space needs a new lock.</strong> Someone who left, or whose access ended, could
        have kept the old key.
      </p>
      <Keeping people={staying()} />
      {broken.length ? (
        <>
          <p>
            {broken.length === 1 ? "One password" : `${broken.length} passwords`} here couldn’t be
            opened. Try reloading first. Unreadable items must be permanently deleted before changing the lock.
          </p>
          <Button
            variant="destructive"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(async () => {
                for (const item of activeBroken.length ? activeBroken : broken) {
                  const result = await changeTrash(item.id, item.updatedAt, item.trashed ? "purge" : "trash");
                  if (!result.ok) return result.error;
                }
                await refresh();
              })
            }
          >
            {activeBroken.length ? "Move unreadable items to Trash" : "Permanently delete unreadable items"}
          </Button>
        </>
      ) : toCheck.length ? (
        <div className="flex flex-wrap gap-2">
          {toCheck.map((member) => (
            <Button
              key={member.id}
              variant="outline"
              size="sm"
              onClick={() => setChecking(member)}
            >
              Check {member.name}
            </Button>
          ))}
        </div>
      ) : (
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const problem = await replace();
              if (problem) return problem;
              toast.success("New lock in place");
            })
          }
        >
          {pending ? "Changing the lock…" : "Change the lock"}
        </Button>
      )}
      <FormError>{error}</FormError>
      <ConfirmPersonDialog
        person={checking}
        onClose={() => setChecking(null)}
        onConfirmed={refresh}
      />
    </div>
  );
}

/**
 * Who gets the new key. The list comes from the server, so the manager has to see it: someone
 * removed earlier should not be on it.
 */
function Keeping({ people }: { people: Member[] }) {
  return (
    <p data-testid="keeping">
      {people.length ? (
        <>
          These people will keep access: <strong>{people.map((each) => each.name).join(", ")}</strong>.
          If anyone shouldn’t be here, remove them first.
        </>
      ) : (
        "Only you will keep access."
      )}
    </p>
  );
}

function RemoveDialog({
  space,
  members,
  member,
  onClose,
  reload,
}: {
  space: Space;
  members: Member[];
  member: Member | null;
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const router = useRouter();
  const { userId, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const { staying, unconfirmed, broken, replace } = useNewKey(space, members);
  const me = member?.id === userId;

  async function remove(target: Member) {
    const result = await removeMember(space.id, target.id);
    if (!result.ok) return result.error;
    if (me) {
      onClose();
      toast.success("You left the space");
      router.push("/shared");
      return refresh();
    }
    // Their access has ended already. If the new lock fails or has to wait, the page asks for it.
    if (unconfirmed(target.id).length || broken.length) await refresh();
    else await replace(target.id).catch(refresh);
    await reload();
    onClose();
    toast.success("Space access removed", {
      description: "They may have kept passwords they saw. Change the important ones.",
    });
  }

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {member ? (
          <>
            <DialogHeader>
              <DialogTitle className="break-words">
                {me ? `Leave ${space.name}?` : `Remove ${member.name}?`}
              </DialogTitle>
              <DialogDescription>
                {me
                  ? "You’ll lose access to its passwords straight away."
                  : "They lose access straight away. They may have kept passwords they saw, so change the important ones."}
              </DialogDescription>
            </DialogHeader>
            {me ? null : <Keeping people={staying(member.id)} />}
            <FormError>{error}</FormError>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() => run(() => remove(member))}
              >
                {pending ? "Working…" : me ? "Leave space" : "Remove access"}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
