"use client";

import { ItemTypeIcon } from "./item-type-icon";
import { Favorite, useLibrary } from "./library";
import { tagsOf } from "@/lib/library";
import { useSecretVisibility } from "@/components/use-secret-visibility";

import { useCopyFeedback } from "./copy-feedback";
import { Copy, CopyPlus, ExternalLink, Eye, EyeOff, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  changeTrash,
  type ItemInfo,
  createItem,
  loadItemInfo,
  recordUse,
  updateItem,
} from "@/app/(vault)/actions";
import { DEFAULT_OPTIONS, generatePassword } from "@/lib/crypto/generator";
import { duplicateOf } from "@/lib/duplicate";
import { FormError, useSubmit } from "@/components/auth/form-parts";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useOpenVault } from "@/components/vault-provider";
import { clearNote, copySecret } from "@/lib/clipboard";
import { type LoginCode, loginCode, parseLoginCodeKey } from "@/lib/crypto/login-code";
import { type Item, sealItem, type Space } from "@/lib/crypto/vault";
import { connectionUri, fields, sshCommand, wifiPayload } from "@/lib/item-details";
import { MoveItem } from "./move-item";
import { SaveTemplate } from "./templates";
import { WifiCode } from "./wifi-code";
import { versionUpdate } from "@/lib/versions";
import { ITEM_TYPES } from "@/lib/items";
import { loadRater, STRONG_ENOUGH } from "@/lib/password-health";
import { cleanSshKey } from "@/lib/ssh-key";
import { cn } from "@/lib/utils";
import { COLORS, colorsFor, initials, websiteLink } from "./display";
import { checkDraft, cleanDraft, type Draft, ItemFields } from "./item-fields";

const timestamp = () => Date.now();

const ACTIVITY: Record<string, string> = {
  item_created: "added this",
  item_updated: "changed this",
  item_moved_out: "moved this to another space",
  item_moved_in: "moved this here from another space",
  change_checked: "marked this as changed after someone left",
  change_unchecked: "put this back on the list to change",
  password_copied: "copied the password",
  password_viewed: "looked at the password",
  code_copied: "copied the login code",
  key_copied: "copied the SSH key or its passphrase",
  key_viewed: "looked at the SSH key or its passphrase",
  link_created: "made a private link to this",
  link_cancelled: "cancelled a private link",
  link_opened: "opened this with a private link",
};

export function ItemDetails({ id }: { id: string }) {
  const { contents } = useOpenVault();
  const [editing, setEditing] = useState<{ secret?: string } | null>(null);
  const [copying, setCopying] = useState(false);
  const item = contents.items.find((each) => each.id === id);
  const space = item && contents.spaces.find((each) => each.id === item.spaceId);

  if (!item || !space) {
    return (
      <div className="grid justify-items-start gap-4">
        <h1 className="text-2xl font-extrabold">This password isn’t here</h1>
        <p className="text-muted-foreground">
          It may have been deleted, or you no longer have access to it.
        </p>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Back to home
        </Link>
      </div>
    );
  }
  if (copying) return <DuplicateItem item={item} space={space} onClose={() => setCopying(false)} />;
  return editing ? (
    <EditItem item={item} space={space} previous={editing.secret} onClose={() => setEditing(null)} />
  ) : (
    <ViewItem
      item={item}
      space={space}
      color={colorsFor(contents.items).get(id)!}
      onEdit={secret => setEditing({ secret })}
      onDuplicate={() => setCopying(true)}
    />
  );
}

function Row({
  label,
  children,
  actions,
}: {
  label: string;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b py-4 last:border-b-0">
      <dt className="sr-only">{label}</dt>
      <dd className="min-w-50 flex-1">
        <span aria-hidden className="block text-[13px] font-semibold text-muted-foreground [overflow-wrap:anywhere]">
          {label}
        </span>
        {children}
      </dd>
      <dd className="flex flex-wrap items-center gap-2">{actions}</dd>
    </div>
  );
}

function CopyButton({ label, onCopy }: { label: string; onCopy: () => Promise<boolean> }) {
  const { icon, confirm } = useCopyFeedback();
  return (
    <Button variant="secondary" className="h-10" onClick={async () => { if (await onCopy()) confirm(); }}>
      {icon} Copy<span className="sr-only"> {label}</span>
    </Button>
  );
}

function ViewItem({
  item,
  space,
  color,
  onEdit,
  onDuplicate,
}: {
  item: Item;
  space: Space;
  color: string;
  onEdit: (secret?: string) => void;
  onDuplicate: () => void;
}) {
  const { change } = useLibrary();
  useEffect(() => {
    change({ type: "access", id: item.id });
  }, [change, item.id]);
  const [showWifi, setShowWifi] = useSecretVisibility();
  const wifi = wifiPayload(item);
  const uri = connectionUri(item);
  const ssh = sshCommand(item);
  const [shown, setShown] = useSecretVisibility();
  const [strong, setStrong] = useState<boolean | null>(null);
  const [info, setInfo] = useState<ItemInfo | "failed" | null>(null);
  const kind = ITEM_TYPES[item.type];
  const website =
    item.type === "login" || item.type === "api-key" ? websiteLink(item.address) : null;
  const codeKey = item.totpKey ? parseLoginCodeKey(item.totpKey) : null;

  const loadInfo = useCallback(
    () => loadItemInfo(item.id).then(
        (result) => setInfo(result ?? "failed"),
        () => setInfo("failed"),
      ),
    [item.id],
  );
  useEffect(() => {
    void loadInfo();
  }, [loadInfo, item.updatedAt]);

  useEffect(() => {
    let current = true;
    loadRater().then(
      (rate) => current && setStrong(item.secret ? rate(item.secret) >= STRONG_ENOUGH : null),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [item.secret]);

  const report = (action: Parameters<typeof recordUse>[1]) =>
    recordUse(item.id, action).then(loadInfo, () => {});

  async function copy(what: string, text: string, action?: Parameters<typeof recordUse>[1]) {
    try {
      await copySecret(text);
    } catch {
      toast.error("Your browser blocked copying. Please try again.");
      return false;
    }
    toast.success(`${what} copied`, {
      description: clearNote(),
    });
    if (action) void report(action);
    return true;
  }

  return (
    <div className="grid gap-5">
      <Link
        href={`/passwords?space=${space.id}`}
        className="max-w-full justify-self-start truncate text-sm font-semibold text-primary hover:underline"
      >
        ← {space.name}
      </Link>
      <div className="flex flex-wrap items-start gap-6">
        <section className="min-w-0 flex-[999_1_min(100%,520px)] rounded-[20px] border bg-card p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-4 pb-2">
            <span
              className={cn(
                "flex size-15 shrink-0 items-center justify-center rounded-[18px] text-[22px] font-extrabold",
                color,
              )}
            >
              <ItemTypeIcon type={item.type} size={28} />
            </span>
            <div className="min-w-50 flex-1">
              <h1 className="text-[26px] leading-tight font-extrabold break-words">{item.name}</h1>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge variant="outline" className="max-w-full bg-muted">
                  <span className="truncate">{space.name}</span>
                </Badge>
                {item.environment && <Badge variant="secondary">{item.environment}</Badge>}
                {tagsOf(item.tags).map(tag => (
                  <Badge key={tag} variant="secondary" className="max-w-full">
                    <span className="truncate">{tag}</span>
                  </Badge>
                ))}
                {strong === null ? null : (
                  <Badge
                    className={strong ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}
                  >
                    {strong ? "Strong" : "Weak"} {kind.secret.toLowerCase()}
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Favorite item={item} />
              {website ? (
                <a
                  href={website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "outline", className: "h-10" })}
                >
                  Open website <ExternalLink aria-hidden />
                  <span className="sr-only">in a new tab</span>
                </a>
              ) : null}
              {space.role === "view" ? null : (
                <Button variant="outline" className="h-10" onClick={() => onEdit()}>
                  <Pencil aria-hidden /> Edit
                </Button>
              )}
              {space.role === "view" ? null : (
                <Button variant="outline" className="h-10" onClick={onDuplicate}>
                  <CopyPlus aria-hidden /> Duplicate
                </Button>
              )}
              <SaveTemplate item={item} />
              {space.role === "manage" ? (
                <>
                  <MoveItem item={item} space={space} />
                  <DeleteItem item={item} />
                </>
              ) : null}
            </div>
          </div>

          <dl>
            {item.address ? (
              <Row
                label={kind.address}
                actions={
                  <CopyButton
                    label={kind.address}
                    onCopy={() => copy(kind.address, item.address)}
                  />
                }
              >
                <span className="text-[17px] break-all">{item.address}</span>
              </Row>
            ) : null}
            {fields[item.type].map(({ key, label, input }) => {
              const value = item.details?.[key];
              if (!value || input === "private") return null;
              return (
                <Row key={key} label={label} actions={
                  <CopyButton label={label} onCopy={() => copy(label, value)} />
                }>
                  <span className="text-[17px] break-all">{value}</span>
                </Row>
              );
            })}
            {item.username ? (
              <Row
                label={kind.username ?? "Username"}
                actions={
                  <CopyButton label="username" onCopy={() => copy("Username", item.username)} />
                }
              >
                <span className="text-[17px] break-all">{item.username}</span>
              </Row>
            ) : null}
            {ssh ? (
              <Row
                label="SSH command"
                actions={<CopyButton label="SSH command" onCopy={() => copy("SSH command", ssh)} />}
              >
                <span className="font-mono text-[15px] break-all">{ssh}</span>
              </Row>
            ) : null}
            {item.secret ? (
              <Row
                label={kind.secret}
                actions={
                  <>
                    <Button
                      variant="outline"
                      className="h-10"
                      onClick={() => {
                        if (!shown) void report("password_viewed");
                        setShown(!shown);
                      }}
                    >
                      {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                      {shown ? "Hide" : "Show"}
                    </Button>
                    <CopyButton
                      label={kind.secret.toLowerCase()}
                      onCopy={() => copy(kind.secret, item.secret, "password_copied")}
                    />
                  </>
                }
              >
                {shown ? (
                  <span className="font-mono text-[17px] break-all whitespace-pre-wrap">
                    {item.secret}
                  </span>
                ) : (
                  <span className="font-mono text-[17px]">
                    <span aria-hidden>••••••••••••••••</span>
                    <span className="sr-only">Hidden</span>
                  </span>
                )}
              </Row>
            ) : null}
            {fields[item.type].map(({ key, label, input }) => {
              const value = item.details?.[key];
              if (!value || input !== "private") return null;
              return (
                <CustomRow key={key} label={label} value={value}
                  onShow={() => void report("key_viewed")}
                  onCopy={() => copy(label, value, "key_copied")} />
              );
            })}
            {item.customFields?.map(({ label, value }) => (
              <CustomRow key={label} label={label} value={value}
                onShow={() => void report("password_viewed")}
                onCopy={() => copy("Field value", value, "password_copied")} />
            ))}
            {codeKey ? (
              <LoginCodeRow
                key={item.totpKey}
                codeKey={codeKey}
                onCopy={(code) => copy("Login code", code, "code_copied")}
              />
            ) : null}
          </dl>
          {item.versions?.length ? (
            <details className="border-t py-4">
              <summary className="cursor-pointer font-semibold">
                Previous {item.type === "api-key" ? "keys" : "passwords"} ({item.versions.length})
              </summary>
              <p className="mt-2 text-sm text-muted-foreground">
                Anyone with access to this space can see these versions.
              </p>
              <dl>
                {item.versions.map(({ secret, changedAt }, index) => (
                  <CustomRow
                    key={item.updatedAt + "-" + index}
                    label={`Saved ${new Date(changedAt).toLocaleString()}`}
                    value={secret}
                    onShow={() => void report("password_viewed")}
                    onCopy={() => copy("Previous version", secret, "password_copied")}
                    onRestore={space.role === "view" ? undefined : () => onEdit(secret)}
                  />
                ))}
              </dl>
            </details>
          ) : null}
          {uri && (
            <div className="grid justify-items-start gap-2 border-t py-4">
              <Button variant="outline" onClick={() => copy("Connection string", uri, "password_copied")}>
                <Copy aria-hidden /> Copy connection string
              </Button>
              <p className="text-sm text-muted-foreground">Includes the database password.</p>
            </div>
          )}
          {wifi && (
            <div className="grid justify-items-start gap-3 border-t py-4">
              <Button variant="outline" aria-expanded={showWifi} onClick={() => {
                if (!showWifi) void report("password_viewed");
                setShowWifi(!showWifi);
              }}>
                {showWifi ? "Hide Wi-Fi QR code" : "Show Wi-Fi QR code"}
              </Button>
              {showWifi && <WifiCode value={wifi} />}
            </div>
          )}
          {item.notes ? (
            <div className="border-t pt-4">
              <h2 className="text-[13px] font-semibold text-muted-foreground">Notes</h2>
              <p className="mt-1.5 text-base leading-relaxed break-words whitespace-pre-wrap">
                {item.notes}
              </p>
            </div>
          ) : null}
        </section>
        <ItemAside info={info} item={item} space={space} />
      </div>
    </div>
  );
}

function CustomRow({ label, value, onShow, onCopy, onRestore }: {
  onRestore?: () => void;
  label: string; value: string; onShow: () => void; onCopy: () => Promise<boolean>;
}) {
  const [shown, setShown] = useSecretVisibility();
  return (
    <Row label={label} actions={
      <>
        <Button variant="outline" className="h-10" onClick={() => {
          if (!shown) onShow();
          setShown(!shown);
        }}>
          {shown ? "Hide" : "Show"}<span className="sr-only"> {label}</span>
        </Button>
        <CopyButton label={label} onCopy={onCopy} />
        {onRestore && <Button variant="outline" className="h-10" onClick={onRestore}>Restore</Button>}
      </>
    }>
      <span className="font-mono break-all whitespace-pre-wrap">{shown ? value : "••••••••••••"}</span>
    </Row>
  );
}

function LoginCodeRow({ codeKey, onCopy }: { codeKey: LoginCode; onCopy: (code: string) => Promise<boolean> }) {
  const { period } = codeKey;
  const [key] = useState(codeKey);
  const [state, setState] = useState<{ code: string; left: number } | null>(null);

  useEffect(() => {
    let current = true;
    const tick = async () => {
      const now = Date.now();
      const code = await loginCode(key, now);
      if (current) setState({ code, left: key.period - (Math.floor(now / 1000) % key.period) });
    };
    void tick();
    const timer = setInterval(tick, 1000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [key]);

  if (!state) return null;
  const { code, left } = state;
  const half = Math.ceil(code.length / 2);
  const share = (left / period) * 100;
  return (
    <Row
      label="Login code"
      actions={
        <>
          <span
            role="img"
            aria-label={`${left} seconds left`}
            className="flex size-11 items-center justify-center rounded-full"
            style={{
              background: `conic-gradient(var(--primary) 0 ${share}%, var(--border) ${share}% 100%)`,
            }}
          >
            <span className="flex size-8.5 items-center justify-center rounded-full bg-card text-xs font-bold">
              {left}s
            </span>
          </span>
          <CopyButton label="login code" onCopy={() => onCopy(code)} />
        </>
      }
    >
      <span data-testid="login-code" className="font-mono text-[26px] tracking-[4px]">
        {code.slice(0, half)} {code.slice(half)}
      </span>
    </Row>
  );
}

const ASIDE = "grid flex-[1_1_300px] gap-4 lg:max-w-95";

/** The same size and place as the real column, so the page does not jump when it arrives. */
function AsideSkeleton({ canManage }: { canManage: boolean }) {
  return (
    <aside className={cn(ASIDE, "motion-reduce:**:animate-none")}>
      <span role="status" className="sr-only">
        Loading who can see this and its activity…
      </span>
      <section className="grid gap-3.5 rounded-[20px] border bg-card p-5.5">
        <h2 className="text-[17px] font-bold">Who can see this</h2>
        <div aria-hidden className="grid gap-3.5">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="flex h-5 items-center justify-between gap-3">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-20" />
          </div>
          {canManage ? (
            <div className="grid gap-2">
              <Skeleton className="my-0.5 h-4 w-40" />
              <Skeleton className="my-0.5 h-4 w-60 max-w-full" />
            </div>
          ) : null}
        </div>
      </section>
      <section className="grid gap-3.5 rounded-[20px] border bg-card p-5.5">
        <h2 className="text-[17px] font-bold">Recent activity</h2>
        <div aria-hidden className="grid gap-3.5">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="grid gap-1.5 py-0.5">
              <Skeleton className={index % 2 ? "h-4 w-40" : "h-4 w-48"} />
              <Skeleton className="h-3 w-32" />
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
}

function ItemAside({
  info,
  item,
  space,
}: {
  info: ItemInfo | "failed" | null;
  item: Item;
  space: Space;
}) {
  const { userId } = useOpenVault();
  if (!info) return <AsideSkeleton canManage={space.role === "manage"} />;
  if (info === "failed") {
    return (
      <p className="flex-[1_1_300px] text-sm text-muted-foreground">
        We couldn’t load who can see this and its activity.
      </p>
    );
  }
  return (
    <aside className={ASIDE}>
      <section className="grid gap-3.5 rounded-[20px] border bg-card p-5.5">
        <h2 className="text-[17px] font-bold">Who can see this</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div aria-hidden="true" className="flex -space-x-2">
            {info.people.slice(0, 3).map((person, index) => (
              <span
                key={person.id}
                title={person.name}
                className={cn("grid size-10 place-items-center rounded-full border-2 border-card text-sm font-bold", COLORS[index])}
              >
                {initials(person.name)}
              </span>
            ))}
            {info.people.length > 3 && (
              <span className="grid min-w-10 place-items-center rounded-full border-2 border-card bg-muted px-2 text-sm font-bold">
                +{info.people.length - 3}
              </span>
            )}
          </div>
          <span className="text-sm text-muted-foreground">
            {info.people.length} {info.people.length === 1 ? "person" : "people"} with access
          </span>
        </div>
        <ul className="grid gap-2.5">
          {info.people.map((person) => (
            <li key={person.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-semibold">
                {person.name}
                {person.id === userId ? " (you)" : ""}
              </span>
              <span className="shrink-0 text-muted-foreground">Can {person.role}</span>
            </li>
          ))}
        </ul>
        {space.role === "manage" ? (
          <div className="grid justify-items-start gap-2 text-sm font-semibold text-primary">
            <Link href={`/shared/${space.id}`} className="hover:underline">
              Choose who can see it
            </Link>
            <Link href={`/shared/${space.id}?item=${item.id}`} className="hover:underline">
              Send it to someone outside the team
            </Link>
          </div>
        ) : null}
      </section>
      <section className="grid gap-3.5 rounded-[20px] border bg-card p-5.5">
        <h2 className="text-[17px] font-bold">Recent activity</h2>
        <Events events={info.activity} />
        {info.hasMore ? <FullHistory item={item} /> : null}
      </section>
    </aside>
  );
}

function Events({ events }: { events: ItemInfo["activity"] }) {
  const { userId } = useOpenVault();
  return (
    <ul className="grid gap-3.5">
      {events.map((event) => (
        <li key={event.id} className="text-sm leading-snug">
          <strong>
            {event.actorId === userId
              ? "You"
              : (event.name ?? (event.actorId ? "Someone who left" : "Someone"))}
          </strong>{" "}
          {ACTIVITY[event.action] ?? "did something"}
          <span className="block text-[13px] text-muted-foreground">
            {new Date(event.at).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function FullHistory({ item }: { item: Item }) {
  const [info, setInfo] = useState<ItemInfo | "failed" | null>(null);

  function load(open: boolean) {
    if (!open) return;
    setInfo(null);
    loadItemInfo(item.id, true).then(
      (result) => setInfo(result ?? "failed"),
      () => setInfo("failed"),
    );
  }

  return (
    <Dialog onOpenChange={load}>
      <DialogTrigger
        render={<Button variant="link" className="h-auto justify-self-start p-0 text-sm" />}
      >
        See full history
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-words">History of {item.name}</DialogTitle>
          <DialogDescription>
            {info && info !== "failed" && info.hasMore
              ? `The latest ${info.activity.length} things that happened, newest first.`
              : "Everything that happened, newest first."}
          </DialogDescription>
        </DialogHeader>
        {info === "failed" ? (
          <p role="alert">We couldn’t load the history. Close this and try again.</p>
        ) : info ? (
          <Events events={info.activity} />
        ) : (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeleteItem({ item }: { item: Item }) {
  const router = useRouter();
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="destructive" className="h-10" />}>
        <Trash2 aria-hidden /> Move to Trash
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {item.name} to Trash?</DialogTitle>
          <DialogDescription>
            This hides it from the space and permanently revokes its private links. Managers can restore it from Trash under Passwords.
          </DialogDescription>
        </DialogHeader>
        <FormError>{error}</FormError>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Keep it</DialogClose>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const result = await changeTrash(item.id, item.updatedAt, "trash");
                if (!result.ok) return result.error;
                toast.success("Moved to Trash");
                router.push("/passwords");
                await refresh();
              })
            }
          >
            {pending ? "Moving…" : "Move to Trash"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A new item in the same space, from an old one without its secrets. */
function DuplicateItem({ item, space, onClose }: { item: Item; space: Space; onClose: () => void }) {
  const router = useRouter();
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const kind = ITEM_TYPES[item.type];
  const [draft, setDraft] = useState<Draft>(() => ({
    ...duplicateOf(item),
    secret: kind.secret === "Password" ? generatePassword(DEFAULT_OPTIONS) : "",
  }));

  async function save() {
    const problem = checkDraft(item.type, draft);
    if (problem) return problem;
    const details = cleanDraft(draft);
    if (!kind.username) details.username = "";
    const sealed = await sealItem(
      { type: item.type, ...details, secretChangedAt: timestamp() },
      space,
    );
    if (sealed.encryptedData.length > 100_000) return "This entry is too large. Shorten its fields.";
    const result = await createItem(sealed);
    if (!result.ok) return result.error;
    toast.success("Copy saved");
    await refresh();
    router.push(`/items/${sealed.id}`);
  }

  return (
    <div className="mx-auto grid max-w-[700px] gap-6">
      <div className="grid gap-1.5">
        <h1 className="text-3xl font-extrabold tracking-tight break-words">Duplicate {item.name}</h1>
        <p className="text-sm text-muted-foreground">
          The copy goes into {space.name}. Its {kind.secret.toLowerCase()}, login code, notes, SSH key
          and the values of custom fields are not copied, so you start with new ones.
        </p>
      </div>
      <form
        className="grid gap-5 rounded-[20px] border bg-card p-5 sm:p-7"
        onSubmit={(event) => {
          event.preventDefault();
          void run(save);
        }}
      >
        <ItemFields
          type={item.type}
          draft={draft}
          onChange={setDraft}
          startWithGenerator={kind.secret === "Password"}
          withExtras={false}
        />
        <FormError>{error}</FormError>
        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            Go back
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save copy"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function EditItem({
  item: latest,
  previous,
  space,
  onClose,
}: {
  item: Item;
  space: Space;
  previous?: string;
  onClose: () => void;
}) {
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  // The version being edited. If someone else saves meanwhile, the server refuses this one.
  const [item] = useState(latest);
  const [draft, setDraft] = useState<Draft>({
    name: item.name,
    address: item.address,
    username: item.username,
    secret: previous ?? item.secret,
    environment: item.environment ?? "",
    details: item.details ?? {},
    customFields: item.customFields ?? [],
    tags: item.tags ?? "",
    notes: item.notes,
    totpKey: item.totpKey ?? "",
  });

  async function save() {
    const problem = checkDraft(item.type, draft, item.details?.sshKey);
    if (problem) return problem;
    const details = cleanDraft(draft);
    const history = versionUpdate(item, details.secret, timestamp());
    const keyChanged = (details.details.sshKey ?? "") !== cleanSshKey(item.details?.sshKey ?? "");
    const keyChangedAt = keyChanged ? timestamp() : item.keyChangedAt;
    const sealed = await sealItem(
      { type: item.type, ...details, ...history, ...(keyChangedAt && { keyChangedAt }) },
      space,
      item.id,
    );
    if (sealed.encryptedData.length > 100_000) return "This entry is too large. Shorten its notes or fields.";
    const result = await updateItem({
      id: item.id,
      keyVersion: sealed.keyVersion,
      encryptedData: sealed.encryptedData,
      updatedAt: item.updatedAt,
    });
    if (!result.ok) {
      void refresh();
      return result.error;
    }
    toast.success("Item saved");
    await refresh();
    onClose();
  }

  return (
    <div className="mx-auto grid max-w-[700px] gap-6">
      <h1 className="text-3xl font-extrabold tracking-tight break-words">Edit {item.name}</h1>
      <form
        className="grid gap-5 rounded-[20px] border bg-card p-5 sm:p-7"
        onSubmit={(event) => {
          event.preventDefault();
          void run(save);
        }}
      >
        <ItemFields
          type={item.type}
          draft={draft}
          onChange={setDraft}
          startWithGenerator={false}
          withExtras={Boolean(item.notes || item.totpKey)}
        />
        {draft.secret !== item.secret ? (
          <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm">
            {previous ? "Review the previous version before saving. " : ""}
            Saving changes only Lokso. Check the {ITEM_TYPES[item.type].secret.toLowerCase()} and
            expiration date on the service first. Everyone in this space can see the last five versions.
          </p>
        ) : null}
        {["sshKey", "sshPassphrase"].some(
          (key) => item.details?.[key] && draft.details[key] !== item.details[key],
        ) ? (
          <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm">
            Saving removes the old SSH key or passphrase from Lokso, and we don’t keep a copy. Make
            sure the server lets you in without it first.
          </p>
        ) : null}
        <FormError>{error}</FormError>
        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            Go back
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}
