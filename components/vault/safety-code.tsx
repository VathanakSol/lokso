"use client";

import { Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { saveContact } from "@/app/(vault)/shared/actions";
import { Field, FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOpenVault } from "@/components/vault-provider";
import { matchesSafetyCode, sealContact } from "@/lib/crypto/identity";

export type Teammate = { id: string; name: string; email: string; publicKey: string };

export function copyText(text: string, done: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(done),
    () => toast.error("Couldn’t copy. Please select the text instead."),
  );
}

export function MySafetyCode({ modal = false }: { modal?: boolean } = {}) {
  const { contents } = useOpenVault();
  if (!contents.identity) return null;
  const { safetyCode } = contents.identity;
  return (
    <section className={modal ? "grid gap-4" : "grid gap-3.5 rounded-[20px] border bg-card p-6"}>
      <div className="grid gap-1.5">
        {modal ? <DialogTitle>Your safety code</DialogTitle> : <h2 className="text-lg font-bold">Your safety code</h2>}
        <p className="text-sm leading-normal text-muted-foreground">
          Give this to teammates you share with, in either direction. It proves it’s really you. It
          isn’t a secret, but send it by chat or phone.
        </p>
      </div>
      <p data-testid="safety-code" className="rounded-xl bg-muted p-3 font-mono text-[15px] font-semibold break-words">
        {safetyCode}
      </p>
      <Button
        variant="secondary"
        size="sm"
        className="justify-self-start"
        onClick={() => copyText(safetyCode, "Safety code copied")}
      >
        <Copy aria-hidden /> Copy code
      </Button>
    </section>
  );
}

/**
 * Asks for the code this person gave the user. The expected code is never shown, so nobody can
 * confirm it without asking them. Keep this outside other forms: React passes submit events up
 * through dialogs.
 */
export function ConfirmPersonDialog({
  person,
  onClose,
  onConfirmed,
}: {
  person: Teammate | null;
  onClose: () => void;
  /** May return a message to show. The dialog closes if it does not. */
  onConfirmed: (person: Teammate) => Promise<string | void>;
}) {
  return (
    <Dialog open={person !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {person ? (
          <ConfirmPerson
            key={person.id}
            person={person}
            onConfirmed={async () => {
              const problem = await onConfirmed(person);
              if (problem) return problem;
              onClose();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ConfirmPerson({
  person,
  onConfirmed,
}: {
  person: Teammate;
  onConfirmed: () => Promise<string | void>;
}) {
  const { userId, accountKey } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [code, setCode] = useState("");

  async function confirm() {
    if (!(await matchesSafetyCode(person, code))) {
      return `That doesn’t match the code we have for ${person.name}. Check it with them. If it still doesn’t match, stop and tell your admin.`;
    }
    const result = await saveContact(person.id, await sealContact(accountKey, userId, person));
    if (!result.ok) return result.error;
    return onConfirmed();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words">Is this really {person.name}?</DialogTitle>
        <DialogDescription className="break-words">
          Ask {person.name} ({person.email}) for their safety code, by phone or chat. It’s on their
          Shared page. You only do this once for each person.
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run(confirm);
        }}
      >
        <Field
          label="Their safety code"
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          className="font-mono"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <FormError>{error}</FormError>
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Confirm"}
        </Button>
      </form>
    </>
  );
}
