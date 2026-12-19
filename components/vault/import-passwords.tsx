"use client";

import { FileUp } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { createItems } from "@/app/(vault)/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { sealItem } from "@/lib/crypto/vault";
import {
  findDuplicates,
  type ImportEntry,
  type ImportFile,
  MAX_FILE_SIZE,
  readImport,
} from "@/lib/import";
import { IMPORT_BATCH } from "@/lib/items";
import { plural } from "./health-panel";
import { SpaceChoice, useSpaceChoice } from "./space-choice";

const panel = "grid gap-5 rounded-[20px] border bg-card p-5 sm:p-7";
const DELETE_FILE =
  "The file still holds every password in readable form. Delete it from your computer, and empty the recycle bin.";

const HELP = [
  ["Chrome or Edge", "Settings → Passwords → Export passwords"],
  ["Firefox", "Menu → Passwords → ⋯ → Export passwords"],
  ["Safari", "File → Export → Passwords"],
  ["Bitwarden, 1Password, LastPass", "Export your vault and choose CSV"],
];

export function ImportPasswords() {
  const { error, pending, run } = useSubmit();
  const [file, setFile] = useState<ImportFile | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  async function choose(chosen: File) {
    if (chosen.size > MAX_FILE_SIZE) return "This file is too big. Please choose one under 5 MB.";
    const result = readImport(new Uint8Array(await chosen.arrayBuffer()));
    if (typeof result === "string") return result;
    setFile(result);
  }

  if (added !== null) {
    return (
      <div className={`${panel} mx-auto max-w-[700px]`}>
        <h1 className="text-3xl font-extrabold tracking-tight">
          {plural(added, "password", "passwords")} added
        </h1>
        <p className="rounded-[14px] bg-amber-50 p-4">
          <strong>One more thing.</strong> {DELETE_FILE}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/" className={buttonVariants()}>
            Go to home
          </Link>
          <Link href="/security" className={buttonVariants({ variant: "outline" })}>
            Check how safe they are
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-[700px] gap-6">
      <div className="grid justify-items-start gap-2.5">
        <Link href="/" className="text-sm font-semibold text-primary hover:underline">
          ← Back to home
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Import from a file</h1>
        <p className="text-muted-foreground">
          Bring passwords over from your browser or another password manager. The file is read on
          your device and locked before anything is saved.
        </p>
      </div>
      {file ? (
        <Review file={file} onBack={() => setFile(null)} onDone={setAdded} />
      ) : (
        <div className={panel}>
          <label className="grid cursor-pointer justify-items-center gap-2 rounded-2xl border-2 border-dashed border-violet-300 p-8 text-center has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
            <FileUp aria-hidden className="size-8 text-primary" />
            <span className="font-bold">{pending ? "Reading…" : "Choose a CSV file"}</span>
            <span className="text-sm text-muted-foreground">
              You’ll see a list before it’s saved
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={pending}
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                // So choosing the same file again still counts as a change.
                event.target.value = "";
                if (chosen) void run(() => choose(chosen));
              }}
            />
          </label>
          <FormError>{error}</FormError>
          <div>
            <h2 className="text-[15px] font-bold">How to get the file</h2>
            <dl className="mt-2 grid gap-2 text-sm">
              {HELP.map(([from, how]) => (
                <div key={from}>
                  <dt className="font-semibold">{from}</dt>
                  <dd className="text-muted-foreground">{how}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

function Review({
  file,
  onBack,
  onDone,
}: {
  file: ImportFile;
  onBack: () => void;
  onDone: (added: number) => void;
}) {
  const { contents, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const space = useSpaceChoice();
  const [left, setLeft] = useState<Set<number>>(new Set());
  const [saved, setSaved] = useState(0);

  const duplicates = useMemo(
    () =>
      findDuplicates(
        file.entries,
        contents.items.filter((item) => item.spaceId === space.spaceId),
      ),
    [file, contents.items, space.spaceId],
  );
  const chosen = file.entries.filter(({ row }) => !duplicates.has(row) && !left.has(row));

  async function save() {
    if (!chosen.length) return "Please choose at least one password.";
    const target = await space.findOrMake();
    if (typeof target === "string") return target;
    const sealed = await Promise.all(chosen.map(({ data }) => sealItem(data, target)));
    let done = 0;
    let problem: string | null = null;
    while (done < sealed.length && !problem) {
      const batch = sealed.slice(done, done + IMPORT_BATCH);
      const result = await createItems({
        spaceId: target.id,
        keyVersion: target.keyVersion,
        items: batch.map(({ id, encryptedData }) => ({ id, encryptedData })),
      }).catch(() => ({ ok: false as const, error: "We lost the connection. Please try again." }));
      if (result.ok) {
        done += batch.length;
        setSaved(saved + done);
      } else {
        problem = result.error;
      }
    }
    // After a problem, what was saved now counts as a duplicate, so a retry carries on from there.
    await refresh();
    if (problem) {
      return done ? `${plural(done, "password was", "passwords were")} saved. ${problem}` : problem;
    }
    onDone(saved + done);
  }

  const toggle = (row: number) => {
    const next = new Set(left);
    if (!next.delete(row)) next.add(row);
    setLeft(next);
  };

  return (
    <form
      className={panel}
      onSubmit={(event) => {
        event.preventDefault();
        void run(save);
      }}
    >
      <div className="grid gap-3">
        <h2 className="text-lg font-bold">
          {plural(file.entries.length, "password", "passwords")} found
        </h2>
        {file.entries.length ? (
          <ul
            tabIndex={0}
            aria-label="Passwords in the file"
            className="max-h-90 overflow-y-auto rounded-[14px] border px-4"
          >
            {file.entries.map((entry) => (
              <Entry
                key={entry.row}
                entry={entry}
                duplicate={duplicates.has(entry.row)}
                checked={!duplicates.has(entry.row) && !left.has(entry.row)}
                disabled={pending}
                onToggle={() => toggle(entry.row)}
              />
            ))}
          </ul>
        ) : null}
        {file.skipped.length ? (
          <details className="rounded-[14px] bg-amber-50 p-4 text-sm">
            <summary className="cursor-pointer font-semibold">
              {plural(file.skipped.length, "entry", "entries")} can’t be imported
            </summary>
            <ul className="mt-2 grid max-h-60 gap-1 overflow-y-auto">
              {file.skipped.map(({ row, name, reason }) => (
                <li key={row} className="break-words">
                  <strong>{name}</strong>: {reason}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      <SpaceChoice
        state={space}
        legend="Choose a space for them. Everyone in that space can see them."
      />
      <FormError>{error}</FormError>
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="outline" disabled={pending} onClick={onBack}>
          Choose another file
        </Button>
        <Button type="submit" disabled={pending || !chosen.length}>
          {pending ? "Saving…" : `Add ${plural(chosen.length, "password", "passwords")}`}
        </Button>
      </div>
    </form>
  );
}

function Entry({
  entry: { data, note },
  duplicate,
  checked,
  disabled,
  onToggle,
}: {
  entry: ImportEntry;
  duplicate: boolean;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="border-b last:border-b-0">
      <label className="flex cursor-pointer items-center gap-3 py-2.5 has-disabled:cursor-default">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled || duplicate}
          onChange={onToggle}
          className="size-5 shrink-0 accent-primary"
        />
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-[15px]">{data.name}</strong>
          <span className="block truncate text-[13px] text-muted-foreground">
            {[data.username, data.address].filter(Boolean).join(" · ")}
          </span>
          {note ? <span className="block text-[13px] text-amber-800">{note}</span> : null}
        </span>
        {duplicate ? (
          <span className="shrink-0 text-[13px] text-muted-foreground">Already there</span>
        ) : null}
      </label>
    </li>
  );
}
