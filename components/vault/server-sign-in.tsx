"use client";

import { KeyRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { FormError, PasswordField } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MAX_SSH_KEY, sshKeyProblem } from "@/lib/ssh-key";
import type { Draft } from "./item-fields";
import { PasswordPicker } from "./password-picker";

const WAYS = [
  ["password", "Password"],
  ["key", "SSH key"],
  ["both", "Both"],
] as const;
type Way = (typeof WAYS)[number][0];

/** What a server asks for: a password, an SSH key or both. Only what is chosen gets saved. */
export function ServerSignIn({
  draft,
  onChange,
  startWithGenerator,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  startWithGenerator: boolean;
}) {
  const { secret } = draft;
  const { sshKey = "", sshPassphrase = "" } = draft.details;
  const [way, setWay] = useState<Way>(sshKey ? (secret ? "both" : "key") : "password");
  // What was typed before switching, so switching back does not lose it.
  const [kept, setKept] = useState({ secret, sshKey, sshPassphrase });
  const [switched, setSwitched] = useState(false);

  function choose(next: Way) {
    if (next === way) return;
    const all = {
      secret: way === "key" ? kept.secret : secret,
      sshKey: way === "password" ? kept.sshKey : sshKey,
      sshPassphrase: way === "password" ? kept.sshPassphrase : sshPassphrase,
    };
    setKept(all);
    setWay(next);
    setSwitched(true);
    const withKey = next !== "password";
    onChange({
      ...draft,
      secret: next === "key" ? "" : all.secret,
      details: {
        ...draft.details,
        sshKey: withKey ? all.sshKey : "",
        sshPassphrase: withKey ? all.sshPassphrase : "",
      },
    });
  }

  const setDetails = (changed: Record<string, string>) =>
    onChange({ ...draft, details: { ...draft.details, ...changed } });

  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">How do you sign in to this server?</legend>
        <div className="flex flex-wrap gap-2">
          {WAYS.map(([each, text]) => (
            <Button
              key={each}
              type="button"
              variant={each === way ? "default" : "outline"}
              aria-pressed={each === way}
              className="h-9.5 px-3.5 text-sm"
              onClick={() => choose(each)}
            >
              {text}
            </Button>
          ))}
        </div>
      </fieldset>
      {way === "key" ? null : (
        <PasswordPicker
          label="Password"
          startWithGenerator={startWithGenerator && !switched}
          value={secret}
          onChange={(value) => onChange({ ...draft, secret: value })}
        />
      )}
      {way === "password" ? null : (
        <div className="grid gap-4 rounded-2xl border-[1.5px] border-violet-300 bg-[#faf8ff] p-4.5">
          <KeyField
            value={sshKey}
            onChange={(value) => setDetails({ sshKey: value })}
            onReplace={() => setDetails({ sshKey: "", sshPassphrase: "" })}
          />
          <PasswordField
            label="Key passphrase (optional)"
            hint="Only if the key asks for one when you use it."
            autoComplete="off"
            maxLength={250}
            required={false}
            value={sshPassphrase}
            onChange={(event) => setDetails({ sshPassphrase: event.target.value })}
          />
        </div>
      )}
    </>
  );
}

function KeyField({
  value,
  onChange,
  onReplace,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Also clears the passphrase, which belongs to the old key. */
  onReplace: () => void;
}) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  // A finished key is not shown, so nobody reads it over a shoulder.
  const [hidden, setHidden] = useState(Boolean(value));
  const [fileError, setFileError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  function update(next: string) {
    setFileError(null);
    onChange(next);
    if (next.trim() && !sshKeyProblem(next)) {
      setHidden(true);
      setTouched(true);
    }
  }

  // Reading a file takes time. Use the form as it is afterwards, or nothing if the field is gone.
  const latest = useRef<typeof update | null>(null);
  useEffect(() => {
    latest.current = update;
    return () => {
      latest.current = null;
    };
  });

  async function read(chosen: File | undefined) {
    if (!chosen) return;
    const text = chosen.size > MAX_SSH_KEY * 2 ? null : await chosen.text().catch(() => null);
    const problem = text === null ? "We couldn’t read this file as an SSH key." : sshKeyProblem(text);
    if (text === null || problem) setFileError(problem);
    else latest.current?.(text);
  }

  if (hidden) {
    const problem = sshKeyProblem(value);
    return (
      <div className="grid gap-2">
        <span className="text-sm font-semibold">SSH private key</span>
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="flex items-center gap-2 text-sm">
            <KeyRound className="size-4 text-primary" aria-hidden /> {" "}
            {problem ? "This key may be incomplete. Replace it." : "Key added. It stays hidden here."}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            autoFocus={touched}
            onClick={() => {
              setHidden(false);
              setTouched(true);
              onReplace();
            }}
          >
            Replace key
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="font-semibold">
        SSH private key
      </Label>
      <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
        Paste the key or choose its file, often called id_ed25519 or id_rsa. Everyone in the space can
        copy it.
      </p>
      <Textarea
        id={id}
        aria-describedby={`${id}-hint`}
        autoFocus={touched}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={MAX_SSH_KEY}
        placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
        className="max-h-48 font-mono text-[13px] md:text-[13px]"
        value={value}
        onChange={(event) => update(event.target.value)}
      />
      <input
        ref={file}
        type="file"
        hidden
        aria-label="SSH key file"
        onChange={(event) => {
          void read(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => file.current?.click()}
      >
        Choose a key file
      </Button>
      <FormError>{fileError}</FormError>
    </div>
  );
}
