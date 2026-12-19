"use client";

import { Copy, Download } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError, useSubmit } from "./form-parts";

type Saved = () => Promise<string | void>;

/** Shows something once, and asks the user to confirm they kept it before going on. */
function SaveStep({
  text,
  fileName,
  fileText,
  confirmation,
  submitLabel,
  onSaved,
  children,
}: {
  text: string;
  fileName: string;
  fileText: string;
  confirmation: string;
  submitLabel: string;
  onSaved: Saved;
  children: React.ReactNode;
}) {
  const id = useId();
  const [saved, setSaved] = useState(false);
  const { error, pending, run } = useSubmit();

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn’t copy. Please write it down instead.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([fileText], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(onSaved);
      }}
    >
      {children}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" className="flex-1" onClick={copy}>
          <Copy aria-hidden /> Copy
        </Button>
        <Button type="button" variant="secondary" className="flex-1" onClick={download}>
          <Download aria-hidden /> Download
        </Button>
      </div>
      <label htmlFor={id} className="flex items-start gap-3 text-[15px]">
        <input
          id={id}
          type="checkbox"
          checked={saved}
          onChange={(event) => setSaved(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
          required
        />
        {confirmation}
      </label>
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}

export function RecoveryKeyStep({
  recoveryKey,
  ...props
}: {
  recoveryKey: string;
  submitLabel: string;
  onSaved: Saved;
}) {
  return (
    <SaveStep
      text={recoveryKey}
      fileName="lokso-recovery.txt"
      fileText={`Lokso recovery key\n\n${recoveryKey}\n\nKeep this somewhere safe and offline. With your phone or a backup code, it lets you set a new master password.\n`}
      confirmation="I’ve saved my recovery key somewhere safe. I won’t be able to see it again."
      {...props}
    >
      <p
        data-testid="recovery-key"
        className="rounded-xl bg-muted p-4 text-center font-mono text-lg leading-8 break-words"
      >
        {recoveryKey}
      </p>
    </SaveStep>
  );
}

export function BackupCodesStep({
  codes,
  ...props
}: {
  codes: string[];
  submitLabel: string;
  onSaved: Saved;
}) {
  return (
    <SaveStep
      text={codes.join("\n")}
      fileName="lokso-backup-codes.txt"
      fileText={`Lokso backup codes\n\n${codes.join("\n")}\n\nEach code works once, in place of the 6-digit code from your phone.\nKeep them away from your recovery key and master password.\n`}
      confirmation="I’ve saved my backup codes. I won’t be able to see them again."
      {...props}
    >
      <ul
        data-testid="backup-codes"
        className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-muted p-4 text-center font-mono text-base"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
    </SaveStep>
  );
}

export const BACKUP_CODES_HELP =
  "If you lose your phone, use one of these instead of the 6-digit code. Each works once.";
