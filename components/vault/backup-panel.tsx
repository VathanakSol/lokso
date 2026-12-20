"use client";

import { Download, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { authorizeBackup, createSpace } from "@/app/(vault)/actions";
import { Field, FormError, PasswordField, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import {
  makeBackup, MAX_BACKUP_BYTES, openBackup, prepareRestore, type Archive,
} from "@/lib/crypto/backup";
import { BACKUP_EVERY_DAYS, lastBackup, needsBackup } from "@/lib/backups";
import { MIN_PASSWORD_LENGTH } from "@/lib/crypto/keys";
import { useInbox } from "./notifications";
import { plural } from "./health-panel";

export function BackupPanel() {
  const { inbox } = useInbox();
  const { contents } = useOpenVault();
  const [now] = useState(() => Date.now());
  const rows = (inbox?.backups ?? []).flatMap(row => {
    const space = contents.spaces.find(each => each.id === row.spaceId);
    const items = contents.items.filter(item => item.spaceId === row.spaceId).length;
    return space && items ? [{ ...row, name: space.name, items, due: needsBackup(row, now) }] : [];
  }).sort((a, b) => (a.last ?? 0) - (b.last ?? 0));
  return (
    <section id="backups" className="grid gap-3 rounded-[20px] border bg-card p-5 sm:p-6">
      <h2 className="text-[19px] font-bold">Encrypted backups</h2>
      <p className="text-sm text-muted-foreground">
        Save a space you manage as an encrypted file. Restore a file into a new space only you can access.
        We remind you after {BACKUP_EVERY_DAYS} days. The date is when a manager last started a download, so
        check that you still have the file and its passphrase.
      </p>
      {rows.length > 0 && (
        <ul data-testid="last-backups" className="divide-y text-sm">
          {rows.map(row => (
            <li key={row.spaceId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
              <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                {row.name}{" "}
                <span className="font-normal text-muted-foreground">· {plural(row.items, "password", "passwords")}</span>
              </span>
              <span className={row.due ? "font-semibold text-amber-800" : "text-muted-foreground"}>
                {lastBackup(row, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <BackupDialog restore={false} />
        <BackupDialog restore />
      </div>
    </section>
  );
}

function BackupDialog({ restore }: { restore: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        {restore ? <Upload aria-hidden /> : <Download aria-hidden />}
        {restore ? "Restore backup" : "Back up a space"}
      </DialogTrigger>
      <DialogContent>
        {open && <BackupForm restore={restore} close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function BackupForm({ restore, close }: { restore: boolean; close: () => void }) {
  const { contents, userId, accountKey, refresh } = useOpenVault();
  const { reload } = useInbox();
  const spaces = contents.spaces.filter(space => space.role === "manage");
  const [chosen, setChosen] = useState(spaces[0]?.id ?? "");
  const space = spaces.find(entry => entry.id === chosen);
  const items = contents.items.filter(item => item.spaceId === chosen);
  const [file, setFile] = useState<File | null>(null);
  const [archive, setArchive] = useState<Archive | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const id = useId();
  const router = useRouter();
  const { pending, error, run } = useSubmit();
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function download() {
    if (!space || !items.length) return "Choose a space with active passwords.";
    if (contents.unreadableItems.some(row => row.spaceId === chosen && !row.trashed)) {
      return "Some passwords in this space couldn’t be opened. Reload before making a backup.";
    }
    if (password.trim().length < MIN_PASSWORD_LENGTH) return "Use at least 12 characters.";
    if (password !== repeat) return "The passphrases don’t match.";
    const text = await makeBackup(space.name, items, password);
    if (!active.current) return;
    const result = await authorizeBackup(space.id, space.keyVersion,
      items.map(({ id, updatedAt }) => ({ id, updatedAt })));
    if (!active.current) return;
    if (!result.ok) return result.error;
    const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = "lokso-" + new Date().toISOString().slice(0, 10) + ".lokso";
      link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    close();
    toast.success("Encrypted backup download started");
    void reload();
  }

  async function recover() {
    if (!archive) {
      if (!file || file.size > MAX_BACKUP_BYTES) return "Choose a Lokso backup up to 4 MB.";
      try {
        const text = await file.text();
        if (!active.current) return;
        const opened = await openBackup(text, password);
        if (!active.current) return;
        setPassword("");
        setArchive(opened);
        setName("Restored " + opened.name.slice(0, 51));
      } catch {
        return "Couldn’t open the backup. Check the file and passphrase.";
      }
      return;
    }
    if (!name.trim()) return "Name the new space.";
    const payload = await prepareRestore(archive, name, accountKey, userId);
    if (!active.current) return;
    const result = await createSpace(payload);
    if (!active.current) return;
    if (!result.ok) return result.error;
    await refresh();
    if (!active.current) return;
    toast.success("Backup restored in a new private space");
    close();
    router.push("/passwords?space=" + payload.id);
  }

  return (
    <form className="grid grid-cols-1 gap-4" onSubmit={event => {
      event.preventDefault();
      void run(restore ? recover : download);
    }}>
      <DialogHeader>
        <DialogTitle>{restore ? "Restore encrypted backup" : "Back up a space"}</DialogTitle>
        <DialogDescription>
          {restore
            ? "Review the backup before saving. Your existing spaces won’t change."
            : "Includes active passwords, their versions, SSH keys and passphrases, custom fields, notes and login codes. Excludes Trash, members and sharing links."}
        </DialogDescription>
      </DialogHeader>
      <fieldset disabled={pending} className="grid min-w-0 grid-cols-1 gap-4">
        {archive ? (
          <>
            <p className="[overflow-wrap:anywhere]">
              <strong>{archive.name}</strong> · {archive.items.length} active · {new Date(archive.saved).toLocaleString()}
            </p>
            <Field label="New private space" maxLength={60} value={name}
              autoComplete="off" onChange={event => setName(event.target.value)} />
          </>
        ) : restore ? (
          <Field label="Backup file" type="file" accept=".lokso"
            onChange={event => setFile(event.target.files?.[0] ?? null)} />
        ) : spaces.length ? (
          <div className="grid gap-2">
            <Label htmlFor={id}>Space</Label>
            <Select id={id} value={chosen} onChange={setChosen} disabled={pending}
              options={spaces.map(entry => [entry.id, entry.name])} className="w-full" />
            <p className="text-muted-foreground">{items.length} active items</p>
          </div>
        ) : <p>You need to manage a space to back it up.</p>}
        {!archive && (restore || space) && (
          <PasswordField label="Backup passphrase" autoComplete="off"
            hint={restore ? undefined : "Use at least 12 characters. Keep it separate from your master password. Lokso can’t recover it."}
            value={password} onChange={event => setPassword(event.target.value)} />
        )}
        {!restore && space && (
          <PasswordField label="Confirm backup passphrase" autoComplete="off"
            value={repeat} onChange={event => setRepeat(event.target.value)} />
        )}
      </fieldset>
      <FormError>{error}</FormError>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={pending || (!restore && (!space || !items.length))}>
          {pending ? "Working…" : archive ? "Restore to new space" : restore ? "Open backup" : "Download backup"}
        </Button>
      </DialogFooter>
    </form>
  );
}
