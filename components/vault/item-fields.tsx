"use client";

import { useId } from "react";
import { CustomFields } from "./custom-fields";
import { Field } from "@/components/auth/form-parts";
import { SmartFields } from "./smart-fields";
import { detailProblem } from "@/lib/item-details";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { loginCodeKeyProblem } from "@/lib/crypto/login-code";
import { ITEM_TYPES, type ItemData, type ItemType } from "@/lib/items";
import { tagsOf } from "@/lib/library";
import { canSignIn, cleanSshKey, sshKeyProblem } from "@/lib/ssh-key";
import { PasswordPicker } from "./password-picker";
import { ServerSignIn } from "./server-sign-in";

export type Draft = Required<Omit<ItemData, "type" | "secretChangedAt" | "keyChangedAt" | "versions">>;

export const EMPTY_DRAFT: Draft = {
  name: "",
  address: "",
  username: "",
  secret: "",
  environment: "",
  details: {},
  customFields: [],
  tags: "",
  notes: "",
  totpKey: "",
};

/** `savedKey` is not checked again, so an older entry with an unusual key can still be edited. */
export function checkDraft(type: ItemType, draft: Draft, savedKey = ""): string | null {
  if (!draft.name.trim()) return "Please give it a name.";
  if (!canSignIn(cleanDraft(draft))) {
    return type === "server"
      ? "Please enter the password or add an SSH key."
      : `Please enter the ${ITEM_TYPES[type].secret.toLowerCase()}.`;
  }
  const { sshKey } = draft.details;
  const keyProblem = sshKey && sshKey !== savedKey ? sshKeyProblem(sshKey) : null;
  if (keyProblem) return keyProblem;
  if (tagsOf(draft.tags).length > 10 || tagsOf(draft.tags).some(tag => tag.length > 30)) {
    return "Use up to 10 tags, each with 30 characters or fewer.";
  }
  return detailProblem({ type, ...cleanDraft(draft) }) ?? (draft.totpKey.trim() ? loginCodeKeyProblem(draft.totpKey) : null);
}

function cleanDetails({ sshKey, sshPassphrase, ...details }: Draft["details"]) {
  const key = cleanSshKey(sshKey ?? "");
  return { ...details, ...(key && { sshKey: key }), ...(key && sshPassphrase && { sshPassphrase }) };
}

export const cleanDraft = (draft: Draft): Draft => ({
  ...draft,
  name: draft.name.trim(),
  customFields: draft.customFields.map(({ label, value }) => ({ label: label.trim(), value })),
  address: draft.address.trim(),
  details: cleanDetails(draft.details),
  username: draft.username.trim(),
  tags: tagsOf(draft.tags).join(","),
  notes: draft.notes.trim(),
  totpKey: draft.totpKey.trim(),
});

export function ItemFields({
  type,
  draft,
  onChange,
  startWithGenerator,
  withExtras = false,
}: {
  type: ItemType;
  draft: Draft;
  onChange: (draft: Draft) => void;
  startWithGenerator: boolean;
  /** Login code and notes. Only for items that already have one, so they can be changed or removed. */
  withExtras?: boolean;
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
      {type === "server" ? (
        <ServerSignIn draft={draft} onChange={onChange} startWithGenerator={startWithGenerator} />
      ) : (
        <PasswordPicker
          key={type}
          label={kind.secret}
          startWithGenerator={startWithGenerator}
          value={draft.secret}
          onChange={(secret) => onChange({ ...draft, secret })}
        />
      )}
      <SmartFields type={type} draft={draft} onChange={onChange} />
      <Field
        {...plain}
        label="Tags (optional)"
        hint="Separate tags with commas. Everyone in this space can see them."
        placeholder="Work, Backend"
        maxLength={300}
        required={false}
        value={draft.tags}
        onChange={edit("tags")}
      />
      <CustomFields fields={draft.customFields} onChange={customFields => onChange({ ...draft, customFields })} />
      {withExtras ? (
        <details className="border-t pt-4" open>
          <summary className="cursor-pointer text-[15px] font-semibold">
            Login code and notes (optional)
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
      ) : null}
    </>
  );
}
