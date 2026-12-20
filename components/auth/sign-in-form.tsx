"use client";

import { Info } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { confirmTotpSetup, getKdf, signIn, startTotpSetup, verifyTotp } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { useVault } from "@/components/vault-provider";
import { derivePasswordKeys, openAccountKey } from "@/lib/crypto/keys";
import { forgetOldDeviceUnlock } from "@/lib/device-unlock";
import { CodeForm, Field, FormError, PasswordField, StepHeading, useSubmit } from "./form-parts";
import { PhoneReset } from "./phone-reset";
import { BACKUP_CODES_HELP, BackupCodesStep } from "./save-step";
import { TotpSetupStep, type TotpSetup } from "./totp-setup-step";

export function SignInForm() {
  const router = useRouter();
  const { unlock } = useVault();
  const { error, pending, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [wrappingKey, setWrappingKey] = useState<CryptoKey | null>(null);
  const [salt, setSalt] = useState("");
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [lostAll, setLostAll] = useState(false);

  async function submitPassword() {
    const kdf = await getKdf(email);
    const keys = await derivePasswordKeys(password, kdf.salt, kdf.params);
    const result = await signIn(email, keys.authKey);
    if (!result.ok) return result.error;

    setPassword("");
    if (result.next === "totp") {
      setSalt(kdf.salt);
      setWrappingKey(keys.wrappingKey);
      return;
    }
    // They signed up but never connected a phone.
    const started = await startTotpSetup();
    if (!started.ok) return started.error;
    setSetup(started);
  }

  if (codes) {
    return (
      <div className="grid gap-5">
        <StepHeading title="Save your backup codes">{BACKUP_CODES_HELP}</StepHeading>
        <BackupCodesStep
          codes={codes}
          submitLabel="Finish"
          onSaved={async () => router.push("/welcome")}
        />
      </div>
    );
  }

  if (setup) {
    return (
      <div className="grid gap-5">
        <StepHeading step={2} total={2} title="Connect your phone">
          Finish setting up your account. Scan this with an authenticator app.
        </StepHeading>
        <TotpSetupStep
          setup={setup}
          onCode={async (code) => {
            const result = await confirmTotpSetup(code);
            if (!result.ok) return result.error;
            setCodes(result.codes);
          }}
        />
      </div>
    );
  }

  if (wrappingKey && lostAll) {
    return (
      <PhoneReset
        onBack={() => setLostAll(false)}
        onDone={async (userId, wrappedAccountKey) => {
          const accountKey = await openAccountKey(wrappingKey, wrappedAccountKey, userId);
          forgetOldDeviceUnlock(userId, salt);
          unlock({ userId, accountKey });
          router.push("/");
        }}
      />
    );
  }

  if (wrappingKey) {
    return (
      <div className="grid gap-5">
        <StepHeading step={2} total={2} title="Check your phone">
          Enter the code from your authenticator app.
        </StepHeading>
        <CodeForm
          submitLabel="Unlock my vault"
          allowBackupCode
          onCode={async (code) => {
            const result = await verifyTotp(code);
            if (!result.ok) return result.error;
            const { userId, wrappedAccountKey, backupCodesLeft } = result;
            const accountKey = await openAccountKey(wrappingKey, wrappedAccountKey, userId);
            forgetOldDeviceUnlock(userId, salt);
            unlock({ userId, accountKey });
            if (backupCodesLeft === null) return router.push("/");
            toast.info(`Backup code used. ${backupCodesLeft} left.`, {
              description: "If your phone is gone, connect a new one here.",
            });
            router.push("/account");
          }}
        />
        <div className="grid">
          <Button
            variant="link"
            className="h-auto min-h-11 whitespace-normal"
            onClick={() => setLostAll(true)}
          >
            Lost your phone and your backup codes?
          </Button>
          <Button variant="link" onClick={() => setWrappingKey(null)}>
            Start again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(submitPassword);
      }}
    >
      <StepHeading step={1} total={2} title="Welcome back">
        Unlock your vault to get started.
      </StepHeading>
      <Field
        label="Work email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <PasswordField
        label="Master password"
        hint="This is the one password you remember. We can’t reset it for you, so keep it safe."
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Unlocking…" : "Continue"}
      </Button>
      <div className="flex flex-wrap justify-between gap-3 text-sm font-semibold text-primary">
        <Link href="/sign-up" className="hover:underline">
          Create an account
        </Link>
        <Link href="/recover" className="hover:underline">
          Forgot password?
        </Link>
      </div>
      <p className="flex gap-3 rounded-[14px] bg-muted px-4 py-3.5 text-sm leading-normal">
        <Info className="mt-0.5 size-4.5 shrink-0" aria-hidden />
        Next, we’ll ask for a 6-digit code from your phone. It keeps your account safe even if
        someone learns your password.
      </p>
    </form>
  );
}
