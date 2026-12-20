"use client";

import { Copy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { getUnlockData } from "@/app/(auth)/actions";
import {
  changePassword,
  createInvite,
  finishPhoneChange,
  renewBackupCodes,
  startPhoneChange,
} from "@/app/(vault)/account/actions";
import {
  CodeForm,
  Field,
  FormError,
  PasswordField,
  StepHeading,
  useSubmit,
} from "@/components/auth/form-parts";
import {
  checkNewPassword,
  type NewPassword,
  NewPasswordFields,
} from "@/components/auth/new-password-fields";
import { BACKUP_CODES_HELP, BackupCodesStep } from "@/components/auth/save-step";
import { type TotpSetup, TotpSetupStep } from "@/components/auth/totp-setup-step";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { derivePasswordKeys, rewrapForPassword } from "@/lib/crypto/keys";
import { forgetDeviceUnlock } from "@/lib/device-unlock";
import { DeviceUnlockSetting } from "./device-unlock";

type Task = "codes" | "phone" | "password";
type Confirmed = { password: string; wrappingKey: CryptoKey; userId: string; wrappedAccountKey: string };

const panel = "grid gap-5 rounded-[20px] border bg-card p-5 sm:p-7";

export function Account({
  email,
  isAdmin,
  backupCodesLeft,
  emailsInvites,
}: {
  email: string;
  isAdmin: boolean;
  backupCodesLeft: number;
  /** Whether the server emails invites, or the admin sends the link. */
  emailsInvites: boolean;
}) {
  const router = useRouter();
  const [task, setTask] = useState<Task | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [setup, setSetup] = useState<TotpSetup | null>(null);

  function finish(message: string) {
    setTask(null);
    setCodes(null);
    setSetup(null);
    toast.success(message);
    router.refresh();
  }

  async function start(authKey: string, code: string) {
    if (task === "codes") {
      const result = await renewBackupCodes(authKey, code);
      if (!result.ok) return result.error;
      setCodes(result.codes);
    } else {
      const result = await startPhoneChange(authKey, code);
      if (!result.ok) return result.error;
      setSetup(result);
    }
  }

  if (codes) {
    return (
      <div className={`${panel} mx-auto max-w-lg`}>
        <StepHeading title="Save your new backup codes">
          {BACKUP_CODES_HELP} Your old codes no longer work.
        </StepHeading>
        <BackupCodesStep
          codes={codes}
          submitLabel="Done"
          onSaved={async () => finish("New backup codes saved")}
        />
      </div>
    );
  }
  if (setup) {
    return (
      <div className={`${panel} mx-auto max-w-lg`}>
        <StepHeading title="Connect your new phone">
          Scan this with the authenticator app on your new phone. The old one works until you
          finish.
        </StepHeading>
        <TotpSetupStep
          setup={setup}
          onCode={async (code) => {
            let result;
            try {
              result = await finishPhoneChange(code);
            } catch {
              return "We couldn’t tell if that worked. Keep both entries in your authenticator app, and next time try the new one first.";
            }
            if (!result.ok) return result.error;
            finish("New phone connected. Other devices were signed out.");
          }}
        />
      </div>
    );
  }
  if (task === "password") {
    return (
      <div className={`${panel} mx-auto max-w-lg`}>
        <ChangePassword
          onDone={() => finish("Master password changed. Other devices were signed out.")}
        />
        <Button variant="link" onClick={() => setTask(null)}>
          Cancel
        </Button>
      </div>
    );
  }
  if (task) {
    return (
      <div className={`${panel} mx-auto max-w-lg`}>
        <ConfirmIdentity onConfirm={start} />
        <Button variant="link" onClick={() => setTask(null)}>
          Cancel
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-[700px] gap-6">
      <div className="grid justify-items-start gap-2.5">
        <Link href="/" className="text-sm font-semibold text-primary hover:underline">
          ← Back to home
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Account and security</h1>
      </div>
      <section className={panel}>
        <div className="grid gap-1.5">
          <h2 className="text-lg font-bold">Master password</h2>
          <p className="text-muted-foreground">
            Think someone may have seen it? Choose a new one. If they may have got into your vault,
            change the passwords inside it too. Your recovery key stays the same.
          </p>
        </div>
        <Button variant="outline" className="justify-self-start" onClick={() => setTask("password")}>
          Change master password
        </Button>
      </section>
      <DeviceUnlockSetting email={email} />
      <section className={panel}>
        <div className="grid gap-1.5">
          <h2 className="text-lg font-bold">Backup codes</h2>
          <p className="text-muted-foreground">
            You have {backupCodesLeft} left. {BACKUP_CODES_HELP}
          </p>
          {backupCodesLeft <= 2 ? (
            <p className="font-semibold text-destructive">Please make new ones soon.</p>
          ) : null}
        </div>
        <Button variant="outline" className="justify-self-start" onClick={() => setTask("codes")}>
          Make new codes
        </Button>
      </section>
      <section className={panel}>
        <div className="grid gap-1.5">
          <h2 className="text-lg font-bold">Your phone</h2>
          <p className="text-muted-foreground">
            Got a new phone, or lost the old one? Connect the new one here.
          </p>
        </div>
        <Button variant="outline" className="justify-self-start" onClick={() => setTask("phone")}>
          Connect a new phone
        </Button>
      </section>
      {isAdmin ? <Invite byEmail={emailsInvites} /> : null}
    </div>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const { userId } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [next, setNext] = useState<NewPassword>({ password: "", repeat: "" });
  const [chosen, setChosen] = useState(false);

  // The new password comes first, because a phone code only lasts a moment.
  if (!chosen) {
    return (
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const problem = await checkNewPassword(next);
            if (problem) return problem;
            setChosen(true);
          });
        }}
      >
        <StepHeading title="Choose a new master password">
          You’ll be signed out on all your other devices, and face unlock turns off. Your recovery key
          stays the same.
        </StepHeading>
        <NewPasswordFields value={next} onChange={setNext} />
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Checking…" : "Continue"}
        </Button>
      </form>
    );
  }
  return (
    <ConfirmIdentity
      title="Now, confirm it’s you"
      passwordLabel="Current master password"
      onConfirm={async (authKey, code, current) => {
        if (current.password === next.password) {
          return "Your new password is the same as the current one. Cancel and choose another.";
        }
        let keys;
        try {
          const { wrappingKey, wrappedAccountKey } = current;
          keys = await rewrapForPassword(wrappingKey, wrappedAccountKey, current.userId, next.password);
        } catch {
          return "That master password isn’t right.";
        }
        let result;
        try {
          result = await changePassword(authKey, code, keys);
        } catch {
          forgetDeviceUnlock(userId);
          return "We couldn’t tell if that worked. Your password may have changed, so next time try the new one first.";
        }
        if (!result.ok) return result.error;
        forgetDeviceUnlock(userId);
        onDone();
      }}
    />
  );
}

export function ConfirmIdentity({
  title = "First, confirm it’s you",
  passwordLabel = "Master password",
  onConfirm,
}: {
  title?: string;
  passwordLabel?: string;
  onConfirm: (authKey: string, code: string, current: Confirmed) => Promise<string | void>;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  return (
    <>
      <StepHeading title={title}>
        Enter your master password, and a code from your phone or a backup code.
      </StepHeading>
      <PasswordField
        label={passwordLabel}
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoFocus
      />
      <CodeForm
        submitLabel="Continue"
        allowBackupCode
        ready={password !== ""}
        onCode={async (code) => {
          if (!password) return "Please enter your master password.";
          const data = await getUnlockData();
          if (!data) return router.push("/sign-in");
          const { authKey, wrappingKey } = await derivePasswordKeys(
            password,
            data.salt,
            data.params,
          );
          const { userId, wrappedAccountKey } = data;
          return onConfirm(authKey, code, { password, wrappingKey, userId, wrappedAccountKey });
        }}
      />
    </>
  );
}

function Invite({ byEmail }: { byEmail: boolean }) {
  const [email, setEmail] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [invite, setInvite] = useState<{ email: string; link: string | null } | null>(null);

  if (confirming) {
    return (
      <section className={panel}>
        <p className="text-sm font-semibold break-words">Inviting {email}</p>
        <ConfirmIdentity
          onConfirm={async (authKey, code) => {
            const result = await createInvite(email, authKey, code);
            if (!result.ok) return result.error;
            const link = result.token && `${window.location.origin}/sign-up#invite=${result.token}`;
            setInvite({ email: result.email, link });
            setEmail("");
            setConfirming(false);
          }}
        />
        <Button variant="link" onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </section>
    );
  }

  return (
    <section className={panel}>
      <div className="grid gap-1.5">
        <h2 className="text-lg font-bold">Invite someone</h2>
        <p className="text-muted-foreground">
          {byEmail
            ? "We’ll email them a link to join."
            : "Make a link and send it to them yourself."}{" "}
          It works once, for 7 days, and only for that email. They start with an empty vault.
        </p>
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setInvite(null);
          setConfirming(true);
        }}
      >
        <Field
          label="Their work email"
          type="email"
          autoComplete="off"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" variant="outline" className="justify-self-start">
          {byEmail ? "Send invite" : "Make invite link"}
        </Button>
      </form>
      {invite && !invite.link ? (
        <p role="status" className="rounded-[14px] bg-muted p-4 text-sm break-words">
          <strong>Invite sent to {invite.email}.</strong> If it doesn’t arrive, ask them to check
          their spam folder, or send it again. A new invite replaces the old one.
        </p>
      ) : null}
      {invite?.link ? (
        <div role="status" className="grid gap-3 rounded-[14px] bg-muted p-4">
          <p className="text-sm font-semibold break-words">Link for {invite.email}</p>
          <p data-testid="invite-link" className="font-mono text-sm break-all">
            {invite.link}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="justify-self-start"
            onClick={() =>
              navigator.clipboard.writeText(invite.link!).then(
                () => toast.success("Link copied"),
                () => toast.error("Couldn’t copy. Please select the link instead."),
              )
            }
          >
            <Copy aria-hidden /> Copy link
          </Button>
        </div>
      ) : null}
    </section>
  );
}
