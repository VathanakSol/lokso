import { Plus, X } from "lucide-react";
import { Field, PasswordField } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { MAX_CUSTOM_FIELDS } from "@/lib/item-details";
import type { Draft } from "./item-fields";

type Fields = Draft["customFields"];

export function CustomFields({ fields, onChange }: {
  fields: Fields;
  onChange: (fields: Fields) => void;
}) {
  function update(index: number, patch: Partial<Fields[number]>) {
    onChange(fields.map((field, i) => i === index ? { ...field, ...patch } : field));
  }
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-3 border-t pt-4">
      <legend className="pr-2 text-sm font-semibold">Custom fields (optional)</legend>
      {fields.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Everyone with access to this space can reveal these values. Private links exclude them.
        </p>
      )}
      {fields.map(({ label, value }, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label={`Label ${index + 1}`} value={label} autoComplete="off" maxLength={60}
            onChange={event => update(index, { label: event.target.value })} />
          <div className="col-start-1 sm:col-start-2">
            <PasswordField key={fields.length} label={`Value ${index + 1}`} value={value}
              autoComplete="off" maxLength={500}
              onChange={event => update(index, { value: event.target.value })} />
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove field ${index + 1}`}
            onClick={() => onChange(fields.filter((_, i) => i !== index))}>
            <X aria-hidden />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" className="justify-self-start"
        disabled={fields.length >= MAX_CUSTOM_FIELDS}
        onClick={() => onChange([...fields, { label: "", value: "" }])}>
        <Plus aria-hidden /> Add field
      </Button>
    </fieldset>
  );
}
