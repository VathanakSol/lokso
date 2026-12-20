"use client";

import { Copy } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { cancelShareLink, createShareLink, type Sharing } from "@/app/(vault)/shared/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { sealPrivateLink } from "@/lib/crypto/private-link";
import type { Item } from "@/lib/crypto/vault";
import { copyText } from "./safety-code";

const LASTS = [
  [1, "1 hour"],
  [24, "1 day"],
  [168, "7 days"],
] as const;
const OPENS = [
  [1, "Once"],
  [5, "5 times"],
] as const;

function Choice<T extends number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([each, text]) => (
          <Button
            key={each}
            variant={each === value ? "default" : "outline"}
            aria-pressed={each === value}
            className="h-9.5 px-3.5 text-sm"
            onClick={() => onChange(each)}
          >
            {text}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

export function PrivateLinks({
  items: all,
  firstItemId,
  links,
  reload,
}: {
  items: Item[];
  firstItemId: string | null;
  links: Sharing["links"];
  reload: () => Promise<void>;
}) {
  const id = useId();
  const { error, pending, run } = useSubmit();
  const [chosen, setChosen] = useState(firstItemId);
  const [hours, setHours] = useState<1 | 24 | 168>(24);
  const [maxOpens, setMaxOpens] = useState<1 | 5>(1);
  const [made, setMade] = useState<{ name: string; link: string } | null>(null);
  // SSH keys are never in a link, so a server without a password has nothing to send.
  const items = all.filter((each) => each.secret);
  const keyOnly = all.find((each) => each.id === chosen && !each.secret);
  // Never swap in another entry by itself: the user could send the wrong one.
  const item = keyOnly ? undefined : (items.find((each) => each.id === chosen) ?? items[0]);

  async function create() {
    if (!item) return "Please choose a password to send.";
    const { fragment, upload } = await sealPrivateLink(item);
    const result = await createShareLink({ ...upload, itemId: item.id, hours, maxOpens });
    if (!result.ok) return result.error;
    setMade({ name: item.name, link: `${window.location.origin}/link#${fragment}` });
    await reload();
  }

  return (
    <section className="grid min-w-0 grid-cols-1 gap-5 rounded-[20px] border bg-card p-5 sm:p-6.5">
      <div>
        <h2 className="text-lg font-bold">Create a private link</h2>
        <p className="mt-1.5 text-sm leading-normal text-muted-foreground">
          Send one password to someone outside the team. No account needed. Notes, login codes and SSH keys aren’t included.
        </p>
      </div>
      {keyOnly ? (
        <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm [overflow-wrap:anywhere]">
          {keyOnly.name} has only an SSH key, so it can’t be sent. Ask the other person for their public
          key and add it to the server instead, or choose another entry.
        </p>
      ) : null}
      {items.length ? (
        <>
          <div className="min-w-0">
            <label htmlFor={id} className="mb-2 block text-sm font-semibold">
              Password to send
            </label>
            <Select
              id={id}
              value={item?.id ?? ""}
              onChange={setChosen}
              className="h-12 w-full px-3.5 text-[15px] font-normal"
              options={[
                ...(item ? [] : [["", "Choose a password"] as const]),
                ...items.map((each) => [each.id, each.name] as const),
              ]}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Choice
              label="Link stops working after"
              options={LASTS}
              value={hours}
              onChange={setHours}
            />
            <Choice label="Can be opened" options={OPENS} value={maxOpens} onChange={setMaxOpens} />
          </div>
          <FormError>{error}</FormError>
          <Button className="sm:justify-self-end" disabled={pending || !item} onClick={() => run(create)}>
            {pending ? "Making a link…" : "Create private link"}
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Add a password to this space first.</p>
      )}
      {made ? (
        <div role="status" className="grid grid-cols-1 gap-3 rounded-[14px] bg-muted p-4">
          <p className="text-sm font-semibold [overflow-wrap:anywhere]">
            Link for {made.name}. Copy it now: we can’t show it again.
          </p>
          <p data-testid="private-link" className="font-mono text-[13px] break-all">
            {made.link}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => copyText(made.link, "Link copied")}
          >
            <Copy aria-hidden /> Copy link
          </Button>
          <p className="text-[13px] text-muted-foreground">
            Anyone who has this link can open it, so send it only to them.
          </p>
        </div>
      ) : null}
      {links.length ? (
        <div className="min-w-0 border-t pt-4">
          <h3 className="text-[15px] font-bold">Links that still work</h3>
          <ul className="mt-2 grid gap-3">
            {links.map((link) => (
              <CurrentLink
                key={link.id}
                link={link}
                name={all.find((each) => each.id === link.itemId)?.name ?? "A password"}
                reload={reload}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function CurrentLink({
  link,
  name,
  reload,
}: {
  link: Sharing["links"][number];
  name: string;
  reload: () => Promise<void>;
}) {
  const { error, pending, run } = useSubmit();
  return (
    <li className="grid min-w-0 gap-1">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm">
          <strong className="block truncate">{name}</strong>
          <span className="text-[13px] text-muted-foreground">
            By {link.createdBy} · opened {link.opened} of {link.maxOpens} · until{" "}
            {new Date(link.expiresAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await cancelShareLink(link.id);
              if (!result.ok) return result.error;
              toast.success("Link cancelled");
              await reload();
            })
          }
        >
          Cancel<span className="sr-only"> link for {name}</span>
        </Button>
      </div>
      <FormError>{error}</FormError>
    </li>
  );
}
