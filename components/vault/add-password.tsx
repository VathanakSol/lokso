"use client";

import { ItemTypeIcon } from "./item-type-icon";
import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createItem } from "@/app/(vault)/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { DEFAULT_OPTIONS, generatePassword } from "@/lib/crypto/generator";
import { sealItem } from "@/lib/crypto/vault";
import { ITEM_TYPES, type ItemType } from "@/lib/items";
import { cn } from "@/lib/utils";
import { checkDraft, cleanDraft, EMPTY_DRAFT, ItemFields } from "./item-fields";
import { canSignIn } from "@/lib/ssh-key";
import { SpaceChoice, useSpaceChoice } from "./space-choice";
import { TemplateList } from "./templates";
import { draftFrom } from "@/lib/templates";

const STEPS = ["What is it?", "Details", "Who can see it?"];
const TYPE_COLORS: Record<ItemType, string> = {
  login: "bg-blue-100 text-blue-700",
  server: "bg-sky-100 text-sky-700",
  database: "bg-violet-100 text-violet-800",
  wifi: "bg-green-100 text-green-700",
  "api-key": "bg-amber-100 text-amber-700",
};

const timestamp = () => Date.now();

function TypeBadge({ type }: { type: ItemType }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-xl font-extrabold",
        TYPE_COLORS[type],
      )}
    >
      <ItemTypeIcon type={type} />
    </span>
  );
}

function Progress({ step }: { step: number }) {
  return (
    <ol aria-label="Progress" className="flex flex-wrap gap-x-7 gap-y-3">
      {STEPS.map((title, index) => {
        const done = index < step;
        return (
          <li
            key={title}
            aria-current={index === step ? "step" : undefined}
            className={cn(
              "flex items-center gap-2.5 text-[15px] font-semibold",
              index > step && "text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-full font-bold",
                done && "bg-green-700 text-white",
                index === step && "bg-primary text-white",
                index > step && "bg-input",
              )}
            >
              {done ? <Check className="size-4" aria-label="Done" /> : index + 1}
            </span>
            {title}
          </li>
        );
      })}
    </ol>
  );
}

export function AddPassword() {
  const router = useRouter();
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const space = useSpaceChoice();

  const [step, setStep] = useState(0);
  const [type, setType] = useState<ItemType>("login");
  const [draft, setDraft] = useState(EMPTY_DRAFT);

  const kind = ITEM_TYPES[type];

  async function save() {
    const target = await space.findOrMake();
    if (typeof target === "string") return target;
    const details = cleanDraft(draft);
    if (!kind.username) details.username = "";
    const item = await sealItem({ type, ...details, secretChangedAt: timestamp() }, target);
    const result = await createItem(item);
    if (!result.ok) return result.error;
    toast.success("Item saved");
    await refresh();
    router.push("/");
  }

  return (
    <div className="mx-auto grid max-w-[700px] gap-6">
      <div className="grid justify-items-start gap-2.5">
        <Link href="/" className="text-sm font-semibold text-primary hover:underline">
          ← Back to home
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Add a password</h1>
      </div>
      <Progress step={step} />

      {step === 0 ? (
        <TemplateList
          onPick={(template) => {
            const makesOwn = ITEM_TYPES[template.type].secret === "Password";
            setDraft({
              ...draftFrom(template),
              secret: makesOwn ? generatePassword(DEFAULT_OPTIONS) : "",
            });
            setType(template.type);
            setStep(1);
          }}
        />
      ) : null}
      {step === 0 ? (
        <ul className="grid gap-3.5 sm:grid-cols-2">
          {(Object.keys(ITEM_TYPES) as ItemType[]).map((option) => (
            <li key={option}>
              <button
                type="button"
                onClick={() => {
                  if (option !== type || !canSignIn(draft)) {
                    const makesOwn = ITEM_TYPES[option].secret === "Password";
                    setDraft({
                      ...draft,
                      details: option === type ? draft.details : {},
                      secret: makesOwn ? generatePassword(DEFAULT_OPTIONS) : "",
                    });
                  }
                  setType(option);
                  setStep(1);
                }}
                className="flex h-full w-full items-center gap-3 rounded-[20px] border bg-card p-4.5 text-left outline-none hover:border-violet-300 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <TypeBadge type={option} />
                <span>
                  <strong className="block text-[15px]">{ITEM_TYPES[option].title}</strong>
                  <span className="text-[13px] text-muted-foreground">
                    {ITEM_TYPES[option].description}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {step === 1 ? (
        <form
          className="grid gap-5 rounded-[20px] border bg-card p-5 sm:p-7"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const problem = checkDraft(type, draft);
              if (problem) return problem;
              setStep(2);
            });
          }}
        >
          <div className="flex items-center gap-3 rounded-[14px] bg-muted px-3.5 py-3">
            <TypeBadge type={type} />
            <div className="min-w-0 flex-1">
              <strong className="block text-[15px]">{kind.title}</strong>
              <span className="text-[13px] text-muted-foreground">{kind.description}</span>
            </div>
            <Button variant="link" className="h-auto p-0 text-sm" onClick={() => setStep(0)}>
              Change
            </Button>
          </div>
          <ItemFields
            type={type}
            draft={draft}
            onChange={setDraft}
            startWithGenerator={kind.secret === "Password"}
          />
          <FormError>{error}</FormError>
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="outline" onClick={() => setStep(0)}>
              Back
            </Button>
            <Button type="submit">Next: who can see it →</Button>
          </div>
        </form>
      ) : null}

      {step === 2 ? (
        <form
          className="grid gap-5 rounded-[20px] border bg-card p-5 sm:p-7"
          onSubmit={(event) => {
            event.preventDefault();
            void run(save);
          }}
        >
          <SpaceChoice
            state={space}
            legend={
              <>
                Choose a space for <strong className="break-words">{draft.name}</strong>. Everyone
                in that space can see it.
              </>
            }
          />
          <FormError>{error}</FormError>
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="outline" disabled={pending} onClick={() => setStep(1)}>
              Back
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save password"}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
