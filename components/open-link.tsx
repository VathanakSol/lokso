"use client";

import { useSecretVisibility } from "@/components/use-secret-visibility";

import { Copy, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { openShareLink } from "@/app/link/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { clearNote, copySecret } from "@/lib/clipboard";
import { type LinkContents, openPrivateLink, readFragment } from "@/lib/crypto/private-link";
import { ITEM_TYPES } from "@/lib/items";

const GONE =
  "This link doesn’t work any more. It may have been opened already, cancelled, or run out. Ask the person who sent it for a new one.";

/** Opening uses up the link, so it waits for a click: chat apps visit links to preview them. */
export function OpenLink() {
  const { error, pending, run } = useSubmit();
  const [opened, setOpened] = useState<{ contents: LinkContents; opensLeft: number } | null>(null);

  async function open() {
    const link = readFragment(window.location.hash);
    if (!link) return "This link is incomplete. Copy the whole link and try again.";
    const result = await openShareLink(link.id);
    if (!result) return GONE;
    const contents = await openPrivateLink(link.id, link.key, result.ciphertext).catch(() => null);
    if (!contents) return "This link is damaged. Ask the person who sent it for a new one.";
    // The key should not stay in this browser's history.
    window.history.replaceState(null, "", window.location.pathname);
    setOpened({ contents, opensLeft: result.opensLeft });
  }

  if (opened) return <Contents {...opened} />;
  return (
    <div className="grid gap-5 rounded-[20px] border bg-card p-6 sm:p-8">
      <div className="grid gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight">Someone sent you a password</h1>
        <p className="text-muted-foreground">
          The link may only work once, so open it when you’re ready to use or save the password.
        </p>
      </div>
      <FormError>{error}</FormError>
      <Button size="lg" disabled={pending} onClick={() => run(open)}>
        {pending ? "Opening…" : "Open it"}
      </Button>
    </div>
  );
}

function Contents({ contents, opensLeft }: { contents: LinkContents; opensLeft: number }) {
  const [shown, setShown] = useSecretVisibility();
  const kind = ITEM_TYPES[contents.type];

  async function copy(what: string, text: string) {
    try {
      await copySecret(text);
      toast.success(`${what} copied`, {
        description: clearNote(),
      });
    } catch {
      toast.error("Your browser blocked copying. Please try again.");
    }
  }

  const row = (label: string, value: string, secret = false) =>
    value ? (
      <div className="flex flex-wrap items-center gap-3 border-b py-4 last:border-b-0">
        <dt className="sr-only">{label}</dt>
        <dd className="min-w-40 flex-1">
          <span aria-hidden className="block text-[13px] font-semibold text-muted-foreground">
            {label}
          </span>
          {!secret ? (
            <span className="text-[17px] break-all">{value}</span>
          ) : shown ? (
            <span className="font-mono text-[17px] break-all whitespace-pre-wrap">{value}</span>
          ) : (
            <span className="font-mono text-[17px]">
              <span aria-hidden>••••••••••••</span>
              <span className="sr-only">Hidden</span>
            </span>
          )}
        </dd>
        <dd className="flex gap-2">
          {secret ? (
            <Button variant="outline" className="h-10" onClick={() => setShown(!shown)}>
              {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              {shown ? "Hide" : "Show"}
            </Button>
          ) : null}
          <Button variant="secondary" className="h-10" onClick={() => copy(label, value)}>
            <Copy aria-hidden /> Copy<span className="sr-only"> {label.toLowerCase()}</span>
          </Button>
        </dd>
      </div>
    ) : null;

  return (
    <div className="grid gap-4 rounded-[20px] border bg-card p-6 sm:p-8">
      <div className="grid gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight break-words">{contents.name}</h1>
        <p className="text-muted-foreground">
          {opensLeft
            ? `This link can be opened ${opensLeft === 1 ? "once more" : `${opensLeft} more times`}.`
            : "This link is now used up. Save the password before you close this page."}
        </p>
      </div>
      <dl>
        {row(kind.address, contents.address)}
        {row(kind.username ?? "Username", contents.username)}
        {row(kind.secret, contents.secret, true)}
      </dl>
    </div>
  );
}
