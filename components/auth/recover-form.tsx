"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { completeRecovery, startRecovery, verifyRecoveryTotp } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { useVault } from "@/components/vault-provider";
import {
  deriveRecoveryKeys,
  importAesKey,
  openAccountKeyForRecovery,
  wrapForNewRecoveryKey,
  wrapForPassword,
} from "@/lib/crypto/keys";
import { forgetDeviceUnlock } from "@/lib/device-unlock";
import { CodeForm, Field, FormError, StepHeading, useSubmit } from "./form-parts";
import { checkNewPassword, NewPasswordFields } from "./new-password-fields";
import { RecoveryKeyStep } from "./save-step";

type Opened = { userId: string; accountKey: Uint8Array<ArrayBuffer> };
type NewKeys = {
  password: Awaited<ReturnType<typeof wrapForPassword>>;
  recovery: Awaited<ReturnType<typeof wrapForNewRecoveryKey>>;
};

export function RecoverForm() {
  const router = useRouter();
  const { unlock } = useVault();
  const { error, pending, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [password, setPassword] = useState({ password: "", repeat: "" });
  const [wrappingKey, setWrappingKey] = useState<CryptoKey | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [newKeys, setNewKeys] = useState<NewKeys | null>(null);

  if (opened && newKeys) {
    return (
      <div className="grid gap-5">
        <StepHeading step={4} total={4} title="Save your new recovery key">
          Your old recovery key stops working when you finish.
        </StepHeading>
        <RecoveryKeyStep
          recoveryKey={newKeys.recovery.recoveryKey}
          submitLabel="Finish"
          onSaved={async () => {
            // Listed one by one so the recovery key itself is never sent.
            const { recoveryAuthKey, recoveryWrappedAccountKey } = newKeys.recovery;
            let result;
            try {
              result = await completeRecovery({
                ...newKeys.password,
                recoveryAuthKey,
                recoveryWrappedAccountKey,
              });
            } catch {
              forgetDeviceUnlock(opened.userId);
              return "We couldn’t tell if that worked. Keep both recovery keys, and try signing in with your new password first.";
            }
            if (!result.ok) return result.error;
            forgetDeviceUnlock(opened.userId);
            unlock({
              userId: opened.userId,
              accountKey: await importAesKey(opened.accountKey),
            });
            router.push("/");
          }}
        />
      </div>
    );
  }

  if (opened) {
    return (
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const problem = await checkNewPassword(password);
            if (problem) return problem;
            const { accountKey, userId } = opened;
            setNewKeys({
              password: await wrapForPassword(accountKey, password.password, userId),
              recovery: await wrapForNewRecoveryKey(accountKey, userId),
            });
            setPassword({ password: "", repeat: "" });
          });
        }}
      >
        <StepHeading step={3} total={4} title="Choose a new password">
          You’ll be signed out on all your other devices.
        </StepHeading>
        <NewPasswordFields value={password} onChange={setPassword} />
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Creating your keys…" : "Continue"}
        </Button>
      </form>
    );
  }

  if (wrappingKey) {
    return (
      <div className="grid gap-5">
        <StepHeading step={2} total={4} title="Check your phone">
          Enter the code from your authenticator app.
        </StepHeading>
        <CodeForm
          submitLabel="Continue"
          allowBackupCode
          onCode={async (code) => {
            const result = await verifyRecoveryTotp(code);
            if (!result.ok) return result.error;
            const { userId, recoveryWrappedAccountKey } = result;
            const accountKey = await openAccountKeyForRecovery(
              wrappingKey,
              recoveryWrappedAccountKey,
              userId,
            );
            setOpened({ userId, accountKey });
          }}
        />
      </div>
    );
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const keys = await deriveRecoveryKeys(recoveryKey);
          if (!keys) return "That recovery key isn’t complete. It has 32 letters and numbers.";
          const result = await startRecovery(email, keys.authKey);
          if (!result.ok) return result.error;
          setRecoveryKey("");
          setWrappingKey(keys.wrappingKey);
        });
      }}
    >
      <StepHeading step={1} total={4} title="Get back into your vault">
        You’ll need the recovery key you saved when you signed up, and your phone or a backup code.
      </StepHeading>
      <Field
        label="Work email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <Field
        label="Recovery key"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="font-mono"
        value={recoveryKey}
        onChange={(event) => setRecoveryKey(event.target.value)}
      />
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Checking…" : "Continue"}
      </Button>
      <Link href="/sign-in" className="text-sm font-semibold text-primary hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}
