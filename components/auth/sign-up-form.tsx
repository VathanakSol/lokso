"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { confirmTotpSetup, getSignUpAccess, signUp, startTotpSetup } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { useVault } from "@/components/vault-provider";
import { createAccountKeys } from "@/lib/crypto/keys";
import { Field, FormError, StepHeading, useSubmit } from "./form-parts";
import { checkNewPassword, NewPasswordFields } from "./new-password-fields";
import { BACKUP_CODES_HELP, BackupCodesStep, RecoveryKeyStep } from "./save-step";
import { TotpSetupStep, type TotpSetup } from "./totp-setup-step";

type Keys = Awaited<ReturnType<typeof createAccountKeys>>;

type Access = { allowed: boolean; email: string | null; token: string | null };

// The invite is in the #fragment, which browsers do not send to servers or put in their logs.
const inviteToken = () => new URLSearchParams(window.location.hash.slice(1)).get("invite");

export function SignUpForm() {
  const router = useRouter();
  const { unlock } = useVault();
  const { error, pending, run } = useSubmit();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState({ password: "", repeat: "" });
  const [keys, setKeys] = useState<Keys | null>(null);
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [access, setAccess] = useState<Access | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    const token = inviteToken();
    getSignUpAccess(token).then(
      (result) => {
        if (!current) return;
        setAccess({ ...result, token });
        if (result.email) setEmail(result.email);
      },
      () => current && setAccess("failed"),
    );
    return () => {
      current = false;
    };
  }, []);

  if (keys && codes) {
    return (
      <div className="grid gap-5">
        <StepHeading step={4} total={4} title="Save your backup codes">
          {BACKUP_CODES_HELP}
        </StepHeading>
        <BackupCodesStep
          codes={codes}
          submitLabel="Finish"
          onSaved={async () => {
            unlock({ userId: keys.upload.userId, accountKey: keys.accountKey });
            router.push("/welcome");
          }}
        />
      </div>
    );
  }

  if (keys && setup) {
    return (
      <div className="grid gap-5">
        <StepHeading step={3} total={4} title="Connect your phone">
          Scan this with an authenticator app, such as Google Authenticator. You’ll need it each
          time you sign in.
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

  if (!access || access === "failed" || !access.allowed) {
    return (
      <div className="grid gap-5">
        <StepHeading title="Create your account">
          {!access
            ? "Checking your invite…"
            : access === "failed"
              ? "We couldn’t check your invite. Please reload the page."
              : "You need an invite to join. Ask your admin for a link. If you already have one, it may have expired or been used."}
        </StepHeading>
        <Link href="/sign-in" className="text-sm font-semibold text-primary hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  if (keys) {
    return (
      <div className="grid gap-5">
        <StepHeading step={2} total={4} title="Save your recovery key">
          If you forget your master password, you’ll need this key to get back in. We don’t keep a
          copy.
        </StepHeading>
        <RecoveryKeyStep
          recoveryKey={keys.recoveryKey}
          submitLabel="Continue"
          onSaved={async () => {
            const created = await signUp({
              ...keys.upload,
              name,
              email,
              inviteToken: access.token,
            });
            if (!created.ok) return created.error;
            const started = await startTotpSetup();
            if (!started.ok) return started.error;
            setSetup(started);
          }}
        />
        <Button variant="link" onClick={() => setKeys(null)}>
          Back
        </Button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const problem = await checkNewPassword(password);
          if (problem) return problem;
          setKeys(await createAccountKeys(password.password));
          setPassword({ password: "", repeat: "" });
        });
      }}
    >
      <StepHeading step={1} total={4} title="Create your account">
        It takes about two minutes. Have your phone nearby.
      </StepHeading>
      <Field
        label="Your name"
        autoComplete="name"
        maxLength={100}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        label="Work email"
        type="email"
        autoComplete="username"
        maxLength={254}
        readOnly={access.email !== null}
        hint={access.email ? "Your invite is for this address." : undefined}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <NewPasswordFields value={password} onChange={setPassword} />
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Creating your keys…" : "Continue"}
      </Button>
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
