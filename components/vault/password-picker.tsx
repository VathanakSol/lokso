"use client";

import { Check, Copy, RefreshCw } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { PasswordField } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copySecret } from "@/lib/clipboard";
import { DEFAULT_OPTIONS, generatePassword, type GeneratorOptions } from "@/lib/crypto/generator";
import { type Assess, loadAssessment } from "@/lib/password-health";
import { cn } from "@/lib/utils";

const STRENGTH = [
  { label: "Very easy to guess.", bar: "bg-red-600", text: "text-red-700" },
  { label: "Easy to guess.", bar: "bg-red-600", text: "text-red-700" },
  { label: "Not strong enough yet.", bar: "bg-amber-500", text: "text-amber-700" },
  { label: "Strong.", bar: "bg-green-600", text: "text-green-700" },
  { label: "Very strong.", bar: "bg-green-600", text: "text-green-700" },
];

const TOGGLES = [
  ["capitals", "Capital letters"],
  ["numbers", "Numbers"],
  ["symbols", "Symbols"],
  ["easyToRead", "Easy to read out loud"],
] as const;

function Strength({ password }: { password: string }) {
  const [assess, setAssess] = useState<Assess | null>(null);
  useEffect(() => {
    loadAssessment().then(
      (loaded) => setAssess(() => loaded),
      () => {},
    );
  }, []);
  if (!assess || !password) return null;
  const { score, estimate } = assess(password);
  const { label, bar, text } = STRENGTH[score];
  return (
    <div className="grid gap-2">
      <div aria-hidden className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((level) => (
          <span
            key={level}
            className={cn("h-2 rounded-full", level <= Math.max(score, 1) ? bar : "bg-input")}
          />
        ))}
      </div>
      <p role="status" className={cn("text-sm font-semibold", text)}>
        {label}{" "}
        <span className="font-normal text-muted-foreground">
          Estimated time to guess offline with slow hashing: {estimate}.
          {password.length > 100 ? " Based on the first 100 characters." : ""}
        </span>
      </p>
    </div>
  );
}

export function PasswordPicker({
  label,
  startWithGenerator,
  value,
  onChange,
}: {
  label: string;
  startWithGenerator: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [making, setMaking] = useState(startWithGenerator);
  // When editing, "type my own" goes back to the saved one.
  const [typed] = useState(startWithGenerator ? "" : value);
  const [options, setOptions] = useState(DEFAULT_OPTIONS);

  function update(next: GeneratorOptions) {
    setOptions(next);
    onChange(generatePassword(next));
  }

  function switchTo(make: boolean) {
    if (make === making) return;
    setMaking(make);
    onChange(make ? generatePassword(options) : typed);
  }

  return (
    <div className="grid gap-3.5 rounded-2xl border-[1.5px] border-violet-300 bg-[#faf8ff] p-4.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold">{label}</span>
        <div className="flex gap-1 rounded-xl bg-secondary p-1">
          {[true, false].map((make) => (
            <button
              key={String(make)}
              type="button"
              aria-pressed={making === make}
              onClick={() => switchTo(make)}
              className="min-h-8 rounded-[9px] px-3 text-[13px] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-card aria-pressed:text-secondary-foreground"
            >
              {make ? "Make one for me" : "I’ll type my own"}
            </button>
          ))}
        </div>
      </div>

      {making ? (
        <div className="flex gap-2">
          <Input
            aria-label={label}
            value={value}
            readOnly
            className="font-mono text-base md:text-base"
          />
          <Button
            variant="outline"
            size="icon-lg"
            aria-label="Make a new one"
            onClick={() => onChange(generatePassword(options))}
          >
            <RefreshCw aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon-lg"
            aria-label="Copy"
            onClick={() =>
              copySecret(value).then(
                () => toast.success("Copied"),
                () => toast.error("Your browser blocked copying. Please try again."),
              )
            }
          >
            <Copy aria-hidden />
          </Button>
        </div>
      ) : (
        <PasswordField
          label={`Type the ${label.toLowerCase()}`}
          autoComplete="off"
          maxLength={4000}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}

      <Strength password={value} />

      {making ? (
        <>
          <div className="flex items-center gap-3.5">
            <label htmlFor={id} className="w-22 shrink-0 text-sm font-semibold">
              Length: {options.length}
            </label>
            <input
              id={id}
              type="range"
              min={8}
              max={64}
              value={options.length}
              onChange={(event) => update({ ...options, length: Number(event.target.value) })}
              className="h-6 min-w-0 flex-1 accent-primary"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {TOGGLES.map(([key, text]) => (
              <Button
                key={key}
                variant="outline"
                size="sm"
                aria-pressed={options[key]}
                onClick={() => update({ ...options, [key]: !options[key] })}
                className="aria-pressed:border-violet-300 aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
              >
                {options[key] ? <Check aria-hidden /> : null}
                {text}
              </Button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
