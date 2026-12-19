"use client";

import { useId } from "react";
import { Field } from "@/components/auth/form-parts";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseLoginCodeKey } from "@/lib/crypto/login-code";
import { ITEM_TYPES, type ItemData, type ItemType } from "@/lib/items";
import { PasswordPicker } from "./password-picker";

export type Draft = Required<Omit<ItemData, "type" | "secretChangedAt">>;

export const EMPTY_DRAFT: Draft = {
  name: "",
  address: "",
  username: "",
  secret: "",
  notes: "",
  totpKey: "",
};

export function checkDraft(type: ItemType, draft: Draft): string | null {
  if (!draft.name.trim()) return "Please give it a name.";
  if (!draft.secret) return `Please enter the ${ITEM_TYPES[type].secret.toLowerCase()}.`;
  if (draft.totpKey.trim() && !parseLoginCodeKey(draft.totpKey)) {
    return "That login code setup key doesn’t look right. Check it, or leave it empty.";
  }
  return null;
}

export const cleanDraft = (draft: Draft): Draft => ({
  ...draft,
  name: draft.name.trim(),
  address: draft.address.trim(),
  username: draft.username.trim(),
  notes: draft.notes.trim(),
  totpKey: draft.totpKey.trim(),
});

export function ItemFields({
  type,
  draft,
  onChange,
  startWithGenerator,
}: {
  type: ItemType;
  draft: Draft;
  onChange: (draft: Draft) => void;
  startWithGenerator: boolean;
}) {
  const notesId = useId();
  const kind = ITEM_TYPES[type];
  const edit = (key: keyof Draft) => (event: { target: { value: string } }) =>
    onChange({ ...draft, [key]: event.target.value });
  const plain = { autoComplete: "off", spellCheck: false } as const;

  return (
    <>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          {...plain}
          label="Give it a name"
          hint="Use a name your team will search for."
          maxLength={100}
          value={draft.name}
          onChange={edit("name")}
          autoFocus
        />
        <Field
          {...plain}
          label={`${kind.address} (optional)`}
          maxLength={500}
          required={false}
          value={draft.address}
          onChange={edit("address")}
        />
      </div>
      {kind.username ? (
        <Field
          {...plain}
          label={kind.username}
          autoCapitalize="none"
          maxLength={250}
          required={false}
          value={draft.username}
          onChange={edit("username")}
        />
      ) : null}
      <PasswordPicker
        key={type}
        label={kind.secret}
        startWithGenerator={startWithGenerator}
        value={draft.secret}
        onChange={(secret) => onChange({ ...draft, secret })}
      />
      <details className="border-t pt-4" open={Boolean(draft.notes || draft.totpKey) || undefined}>
        <summary className="cursor-pointer text-[15px] font-semibold">
          Add more (optional): login codes, notes
        </summary>
        <div className="mt-4 grid gap-5">
          <Field
            {...plain}
            label="Login code setup key"
            hint="For sites that ask for a 6-digit code. Paste the key they show next to the QR code."
            autoCapitalize="none"
            className="font-mono"
            maxLength={1000}
            required={false}
            value={draft.totpKey}
            onChange={edit("totpKey")}
          />
          <div className="grid gap-2">
            <Label htmlFor={notesId} className="font-semibold">
              Notes
            </Label>
            <Textarea
              {...plain}
              id={notesId}
              maxLength={5000}
              value={draft.notes}
              onChange={edit("notes")}
            />
          </div>
        </div>
      </details>
    </>
  );
}
