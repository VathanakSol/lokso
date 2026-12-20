import { useId } from "react";
import { Field } from "@/components/auth/form-parts";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { environments, fields, type Environment } from "@/lib/item-details";
import type { ItemType } from "@/lib/items";
import type { Draft } from "./item-fields";

export function SmartFields({ type, draft, onChange }: {
  type: ItemType;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  const prefix = useId();
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <legend className="mb-3 font-semibold">Additional details (optional)</legend>
      <div className="grid content-start gap-2">
        <Label htmlFor={prefix}>Environment</Label>
        <Select<Environment>
          id={prefix}
          className="w-full"
          value={draft.environment}
          options={[["", "None"], ...environments.map(name => [name, name] as const)]}
          onChange={environment => onChange({ ...draft, environment })}
        />
      </div>
      {/* ServerSignIn asks for the private ones. */}
      {fields[type].filter(({ input }) => input !== "private").map(({ key, label, options, input }) => {
        const id = prefix + key;
        const value = draft.details[key] ?? "";
        const update = (next: string) =>
          onChange({ ...draft, details: { ...draft.details, [key]: next } });
        if (options) return (
          <div key={key} className="grid content-start gap-2">
            <Label htmlFor={id}>{label}</Label>
            <Select
              id={id}
              className="w-full"
              value={value}
              options={[["", "Not specified"], ...options.map(name => [name, name] as const)]}
              onChange={update}
            />
          </div>
        );
        return (
          <Field key={key} label={label} type={input ?? "text"} required={false}
            autoComplete="off" spellCheck={false} maxLength={250} value={value}
            onChange={event => update(event.target.value)} />
        );
      })}
    </fieldset>
  );
}
