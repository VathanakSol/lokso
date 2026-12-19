"use client";

import { useSecretVisibility } from "@/components/use-secret-visibility";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { isNewVersion, NEW_VERSION } from "@/lib/new-version";

// Inputs here have no `name` on purpose: if a form is submitted before the page is
// interactive, the browser would otherwise put the password in the URL.

export function useSubmit() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  /** Runs a step, showing whatever message it returns. */
  async function run(step: () => Promise<string | void>) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      // Let the busy state paint before key derivation holds up the page.
      await new Promise((resolve) => setTimeout(resolve, 30));
      setError((await step()) ?? null);
    } catch (error) {
      setError(isNewVersion(error) ? NEW_VERSION : "Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return { error, pending, run };
}

export function StepHeading({
  step,
  total,
  title,
  children,
}: {
  step?: number;
  total?: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-5">
      {step && total ? (
        <div className="flex items-center gap-2">
          {Array.from({ length: total }, (_, index) => (
            <span
              key={index}
              aria-hidden
              className={cn("h-1.5 w-8 rounded-full", index < step ? "bg-primary" : "bg-input")}
            />
          ))}
          <span className="ml-1.5 text-[13px] font-semibold text-muted-foreground">
            Step {step} of {total}
          </span>
        </div>
      ) : null}
      <div className="grid gap-2">
        <h2 className="text-3xl font-extrabold tracking-tight">{title}</h2>
        <p className="text-base text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

type FieldProps = { label: string; hint?: string } & Omit<
  React.ComponentProps<typeof Input>,
  "id" | "name"
>;

function FieldFrame({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="font-semibold">
        {label}
      </Label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Field({ label, hint, ...props }: FieldProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} required {...props} />
    </FieldFrame>
  );
}

export function PasswordField({ label, hint, ...props }: FieldProps) {
  const id = useId();
  const [visible, setVisible] = useSecretVisibility();
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="pr-13"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={256}
          required
          {...props}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute top-1 right-1"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </div>
    </FieldFrame>
  );
}

export function FormError({ children }: { children: string | null }) {
  return (
    <p role="alert" className={cn("text-sm font-semibold text-destructive", !children && "hidden")}>
      {children}
    </p>
  );
}

export function CodeForm({
  label = "6-digit code",
  submitLabel,
  allowBackupCode = false,
  onCode,
}: {
  label?: string;
  allowBackupCode?: boolean;
  submitLabel: string;
  onCode: (code: string) => Promise<string | void>;
}) {
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const { error, pending, run } = useSubmit();
  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const message = await onCode(code);
          if (message) setCode("");
          return message;
        });
      }}
    >
      {backup ? (
        <Field
          key="backup"
          label="Backup code"
          hint="One of the codes you saved when you signed up. Each works once."
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          className="font-mono"
          autoFocus
        />
      ) : (
        <Field
          key="phone"
          label={label}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          title="Enter the 6 digits"
          className="font-mono text-2xl tracking-[0.2em] md:text-2xl"
          autoFocus
        />
      )}
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Checking…" : submitLabel}
      </Button>
      {allowBackupCode ? (
        <Button
          type="button"
          variant="link"
          onClick={() => {
            setCode("");
            setBackup(!backup);
          }}
        >
          {backup ? "Use my phone instead" : "Lost your phone? Use a backup code"}
        </Button>
      ) : null}
    </form>
  );
}
