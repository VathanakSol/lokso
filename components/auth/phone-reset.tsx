"use client";

import { Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { askPhoneReset, finishPhoneReset, startPhoneReset } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Field, FormError, StepHeading, useSubmit } from "./form-parts";
import { BACKUP_CODES_HELP, BackupCodesStep } from "./save-step";
import { TotpSetupStep, type TotpSetup } from "./totp-setup-step";

type Done = { userId: string; wrappedAccountKey: string; codes: string[] };

/** For someone with neither their phone nor a backup code. They already gave their master password. */
export function PhoneReset({
  onDone,
  onBack,
}: {
  onDone: (userId: string, wrappedAccountKey: string) => Promise<string | void>;
  onBack: () => void;
}) {
  const { error, pending, run } = useSubmit();
  const [asked, setAsked] = useState<string | null>(null);
  const [using, setUsing] = useState(false);
  const [code, setCode] = useState("");
  const [readyAt, setReadyAt] = useState<number | null>(null);
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  if (done) {
    return (
      <div className="grid gap-5">
        <StepHeading title="Save your new backup codes">
          {BACKUP_CODES_HELP} Your old ones don’t work any more.
        </StepHeading>
        <BackupCodesStep
          codes={done.codes}
          submitLabel="Open my vault"
          onSaved={() => onDone(done.userId, done.wrappedAccountKey)}
        />
      </div>
    );
  }

  if (setup) {
    return (
      <div className="grid gap-5">
        <StepHeading title="Connect your new phone">
          Scan this with an authenticator app. Your old phone stops working, and other devices are
          signed out.
        </StepHeading>
        <TotpSetupStep
          setup={setup}
          onCode={async (totpCode) => {
            const result = await finishPhoneReset(code, totpCode);
            if (!result.ok) return result.error;
            setDone(result);
          }}
        />
      </div>
    );
  }

  if (using) {
    return (
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            setReadyAt(null);
            const result = await startPhoneReset(code);
            if (!result.ok) return result.error;
            if ("readyAt" in result) setReadyAt(result.readyAt);
            else setSetup({ secret: result.secret, email: result.email });
          });
        }}
      >
        <StepHeading title="Use your reset code">
          It works 24 hours after your admin approves it, for 7 days.
        </StepHeading>
        <Field
          label="Reset code"
          hint="The whole code you saved when you asked."
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          className="font-mono"
          autoFocus
        />
        {readyAt ? (
          <p role="status" className="rounded-[14px] bg-muted px-4 py-3 text-sm">
            Your admin approved it. Come back after{" "}
            <strong>
              {new Date(readyAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            </strong>
            . The wait gives you time to stop it if it wasn’t you.
          </p>
        ) : null}
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Checking…" : "Continue"}
        </Button>
        <Button type="button" variant="link" onClick={() => setUsing(false)}>
          Back
        </Button>
      </form>
    );
  }

  if (asked) {
    return (
      <div className="grid gap-5">
        <StepHeading title="Save this code, then speak to your admin">
          You need all of it later. We can’t show it again.
        </StepHeading>
        <p
          data-testid="reset-code"
          className="rounded-xl bg-muted p-4 text-center font-mono text-lg font-semibold break-words"
        >
          {asked}
        </p>
        <Button
          variant="secondary"
          onClick={() =>
            navigator.clipboard.writeText(asked).then(
              () => toast.success("Copied", { description: "After saving it, copy something else to clear it." }),
              () => toast.error("Couldn’t copy. Please write it down instead."),
            )
          }
        >
          <Copy aria-hidden /> Copy
        </Button>
        <ol className="grid list-decimal gap-2 pl-5 text-[15px]">
          <li>
            Call or meet your admin. Read them only the first four characters:{" "}
            <strong className="font-mono">{asked.slice(0, 4)}</strong>. Keep the rest to yourself.
          </li>
          <li>They approve it on their Security screen.</li>
          <li>
            24 hours later, sign in here with your master password and choose “I already have a reset
            code”.
          </li>
        </ol>
        <p className="rounded-[14px] bg-muted px-4 py-3 text-sm">
          If you find your phone or a backup code, just sign in as usual. That cancels this.
        </p>
        <Button variant="outline" onClick={onBack}>
          I’ve saved the code
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <StepHeading title="Lost your phone and backup codes?">
        An admin on your team can let you connect a new phone. It takes at least 24 hours.
      </StepHeading>
      <p className="text-[15px] leading-normal text-muted-foreground">
        You’ll get a code to keep, and you’ll need to speak to your admin. They can’t see your
        passwords or your master password. If you asked before, asking again replaces that request until it’s approved.
      </p>
      <FormError>{error}</FormError>
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          run(async () => {
            const result = await askPhoneReset();
            if (!result.ok) return result.error;
            setAsked(result.code);
          })
        }
      >
        {pending ? "Asking…" : "Ask my admin"}
      </Button>
      <Button variant="outline" onClick={() => setUsing(true)}>
        I already have a reset code
      </Button>
      <Button variant="link" onClick={onBack}>
        Go back
      </Button>
    </div>
  );
}
