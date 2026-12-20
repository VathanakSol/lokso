"use client";

import { useSecretVisibility } from "@/components/use-secret-visibility";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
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

/**
 * On a slow connection, people and password managers fill a field in before the page is
 * interactive. React does not report that text, so the form would be sent as if it were empty.
 */
function useEarlyText({ value, onChange }: Pick<FieldProps, "value" | "onChange">) {
  const input = useRef<HTMLInputElement>(null);
  const report = useEffectEvent(() => {
    const target = input.current;
    if (!target || typeof value !== "string" || target.value === value) return;
    onChange?.({ target, currentTarget: target } as React.ChangeEvent<HTMLInputElement>);
  });
  useEffect(() => report(), []);
  return input;
}

export function Field({ label, hint, ...props }: FieldProps) {
  const id = useId();
  const input = useEarlyText(props);
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <Input ref={input} id={id} aria-describedby={hint ? `${id}-hint` : undefined} required {...props} />
    </FieldFrame>
  );
}

export function PasswordField({ label, hint, ...props }: FieldProps) {
  const id = useId();
  const input = useEarlyText(props);
  const [visible, setVisible] = useSecretVisibility();
  return (
    <FieldFrame id={id} label={label} hint={hint}>
      <div className="relative">
        <Input
          ref={input}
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

const CODE_LENGTH = 6;

/**
 * Six squares for a phone code. They are drawn behind one invisible input, so pasting, autofill
 * and screen readers work as they do for any other field.
 */
function CodeSquares({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Pick<React.ComponentProps<"input">, "autoFocus" | "readOnly" | "aria-invalid">) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label}>
      <div className="group relative w-full max-w-105">
        <div aria-hidden className="grid grid-cols-6 gap-2 sm:gap-2.5">
          {Array.from({ length: CODE_LENGTH }, (_, index) => (
            <span
              key={index}
              className={cn(
                "grid aspect-square place-items-center rounded-lg border-[1.5px] border-input bg-card font-mono text-2xl font-semibold transition-colors",
                index < value.length && "border-primary",
                props["aria-invalid"] && "border-destructive",
                index === Math.min(value.length, CODE_LENGTH - 1) &&
                  "group-focus-within:border-ring group-focus-within:ring-3 group-focus-within:ring-ring/50",
              )}
            >
              {value[index] ??
                (index === value.length ? (
                  <span className="hidden h-6 w-px animate-caret-blink bg-foreground group-focus-within:block motion-reduce:animate-none" />
                ) : null)}
            </span>
          ))}
        </div>
        <input
          id={id}
          value={value}
          onChange={(event) =>
            onChange(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))
          }
          // The cursor is drawn after the last digit, so keep the real one there too.
          onSelect={({ currentTarget: input }) => {
            const end = input.value.length;
            if (input.selectionStart === input.selectionEnd && input.selectionEnd !== end) {
              input.setSelectionRange(end, end);
            }
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          title="Enter the 6 digits"
          required
          className="absolute inset-0 size-full cursor-text text-base opacity-0"
          {...props}
        />
      </div>
    </FieldFrame>
  );
}

/** Asks for a phone code, and sends it as soon as the last digit is in. */
export function CodeForm({
  label = "6-digit code",
  submitLabel,
  allowBackupCode = false,
  ready = true,
  onCode,
}: {
  label?: string;
  allowBackupCode?: boolean;
  submitLabel: string;
  /** False while something else has to be filled in first. The code then waits for the button. */
  ready?: boolean;
  onCode: (code: string) => Promise<string | void>;
}) {
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const { error, pending, run } = useSubmit();

  const submit = (value: string) =>
    run(async () => {
      const message = await onCode(value);
      if (message) setCode("");
      return message;
    });

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(code);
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
        <CodeSquares
          key="phone"
          label={label}
          value={code}
          onChange={(next) => {
            setCode(next);
            if (ready && next.length === CODE_LENGTH && next !== code) void submit(next);
          }}
          readOnly={pending}
          aria-invalid={error && !code ? true : undefined}
          autoFocus={ready}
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
          className="h-auto min-h-11 whitespace-normal"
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
