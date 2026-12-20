"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  approvePhoneReset,
  declinePhoneReset,
  loadPhoneResets,
  type PhoneReset,
} from "@/app/(vault)/security/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ConfirmIdentity } from "./account";
import { useInbox } from "./notifications";

const when = (time: number) =>
  new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** For admins: teammates who lost both their phone and their backup codes. */
export function PhoneResets({ emailOn }: { emailOn: boolean }) {
  const { inbox, reload: reloadInbox } = useInbox();
  const waiting = inbox?.phoneResets;
  const [resets, setResets] = useState<PhoneReset[] | "failed">([]);
  const load = useCallback(
    () => loadPhoneResets().then((rows) => setResets(rows ?? "failed"), () => setResets("failed")),
    [],
  );
  useEffect(() => {
    void load();
  }, [load, waiting]);
  const reload = async () => {
    await Promise.all([load(), reloadInbox()]);
  };

  if (resets === "failed") {
    return (
      <p role="alert" className="rounded-[20px] border bg-card p-5 text-sm">
        We couldn’t check if a teammate lost their phone. Please reload the page.
      </p>
    );
  }
  if (!resets.length) return null;
  return (
    <section className="rounded-[20px] border-[1.5px] border-amber-300 bg-card p-5 sm:p-6">
      <h2 className="text-[19px] font-bold">Lost phone</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        These teammates say they lost their phone and their backup codes.
      </p>
      <ul className="mt-2 divide-y">
        {resets.map((reset) => (
          <Reset key={`${reset.userId}${reset.codeStart}`} reset={reset} reload={reload} emailOn={emailOn} />
        ))}
      </ul>
    </section>
  );
}

type Props = { reset: PhoneReset; reload: () => Promise<void>; emailOn: boolean };

function Reset({ reset, reload, emailOn }: Props) {
  const { error, pending, run } = useSubmit();
  const { userId, name, email, codeStart, askedAt, readyAt } = reset;
  return (
    <li className="grid gap-2 py-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <p className="text-[15px] font-semibold break-words">{name}</p>
          <p className="text-[13px] break-words text-muted-foreground">
            {email} · {readyAt ? `approved, works from ${when(readyAt)}` : `asked ${when(askedAt)}`}
          </p>
        </div>
        {readyAt ? null : <Approve reset={reset} reload={reload} emailOn={emailOn} />}
        <Button
          variant="outline"
          className="h-10"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await declinePhoneReset(userId, codeStart);
              await reload();
              if (!result.ok) return result.error;
              toast.success(readyAt ? "Request stopped" : "Request declined");
            })
          }
        >
          {readyAt ? "Stop it" : "Decline"}
          <span className="sr-only"> for {name}</span>
        </Button>
      </div>
      <FormError>{error}</FormError>
    </li>
  );
}

function Approve({ reset, reload, emailOn }: Props) {
  const { userId, name, codeStart } = reset;
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setMatches(false);
      }}
    >
      <DialogTrigger render={<Button className="h-10" />}>
        Check<span className="sr-only"> {name}</span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {matches ? (
          <>
            <DialogTitle className="sr-only">Confirm a new phone for {name}</DialogTitle>
            <ConfirmIdentity
              onConfirm={async (authKey, code) => {
                const result = await approvePhoneReset(userId, codeStart, authKey, code);
                if (!result.ok) return result.error;
                toast.success("Approved", { description: "It works in 24 hours." });
                setOpen(false);
                await reload();
              }}
            />
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="break-words">Is this really {name}?</DialogTitle>
              <DialogDescription>
                Meet them, or call them on a number you already had. Don’t trust a message or email.
                Ask them to read you the first four characters of their reset code.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-[14px] bg-muted p-4 text-center">
              <p className="text-sm text-muted-foreground">They should say</p>
              <p data-testid="code-start" className="mt-1 font-mono text-2xl font-bold tracking-widest">
                {codeStart}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              Don’t read it to them first. After you approve, they can connect a new phone in 24
              hours with their master password. You can stop it until then.{" "}
              {emailOn
                ? "We’ll email them about it."
                : "Email isn’t set up, so the real owner only hears about it if they’re signed in. Be extra sure."}
            </p>
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" onClick={() => setOpen(false)}>
                It doesn’t match
              </Button>
              <Button onClick={() => setMatches(true)}>They said this code</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
