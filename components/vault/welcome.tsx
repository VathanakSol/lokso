"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { cn } from "@/lib/utils";
import { MySafetyCode } from "./safety-code";

const GOOD_TO_KNOW = [
  [
    "Your vault locks itself",
    "It locks when you reload the page or step away for a while. Your master password opens it again.",
  ],
  ["Find anything fast", "Press Ctrl K (or ⌘ K on a Mac) on Home or Passwords and start typing."],
  [
    "Keep your recovery key and backup codes safe",
    "Store them away from your phone. If you forget your master password or lose your phone, they’re the only way back in.",
  ],
];

function Step({
  number,
  title,
  text,
  done,
  children,
}: {
  number: number;
  title: string;
  text: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="welcome-step flex gap-4 rounded-[20px] border bg-card p-5 sm:p-6">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full font-bold text-white",
          done ? "bg-green-700" : "bg-primary",
        )}
      >
        {done ? <Check className="size-4" role="img" aria-label="Done" /> : number}
      </span>
      <div className="grid min-w-0 flex-1 gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-bold break-words">{title}</h2>
          <p className="text-[15px] leading-normal text-muted-foreground">{text}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">{children}</div>
      </div>
    </li>
  );
}

/** Shown once after signing up. Home links back to it until the vault has its first password. */
export function Welcome({ name, isAdmin }: { name: string; isAdmin: boolean }) {
  const { contents } = useOpenVault();
  const { items, spaces, pending } = contents;
  const hasItems = items.length > 0;
  const sharing = spaces.some((space) => space.memberCount > 1);

  return (
    <div className="mx-auto grid max-w-[700px] grid-cols-1 gap-6">
      <div className="grid gap-1.5">
        <h1 className="text-[32px] leading-tight font-extrabold tracking-tight break-words">
          Welcome to Lokso, {name}
        </h1>
        <p className="text-[17px] text-muted-foreground">
          Your vault is ready. Here’s how to get started.
        </p>
      </div>

      <ol className="grid grid-cols-1 gap-3.5">
        <Step
          number={1}
          title="Add your first password"
          text="Start with one you use every day, or bring in the ones saved in your browser or old password app."
          done={hasItems}
        >
          <Link
            href="/add"
            className={cn(buttonVariants({ variant: hasItems ? "outline" : "default" }))}
          >
            Add a password
          </Link>
          <Link href="/import" className={cn(buttonVariants({ variant: "outline" }))}>
            Import from a file
          </Link>
        </Step>
        {pending.length ? (
          <Step
            number={2}
            title="Open what your team shared"
            text={`${pending[0].sender.name}${pending.length > 1 ? " and others" : ""} shared passwords with you. Check it’s really them, then open them.`}
            done={false}
          >
            <Link href="/shared" className={cn(buttonVariants())}>
              Open them
            </Link>
          </Step>
        ) : (
          <Step
            number={2}
            title="Share with your team"
            text={
              isAdmin
                ? "Invite your teammates first. Once they’ve joined, add them to a space to share everything in it."
                : "Passwords live in spaces. Add a teammate to a space to share everything in it."
            }
            done={sharing}
          >
            {isAdmin ? (
              <Link href="/account" className={cn(buttonVariants({ variant: "secondary" }))}>
                Invite someone
              </Link>
            ) : null}
            <Link href="/shared" className={cn(buttonVariants({ variant: "outline" }))}>
              See shared spaces
            </Link>
          </Step>
        )}
      </ol>

      <MySafetyCode />

      <section className="rounded-[20px] border bg-card p-5 sm:p-6">
        <h2 className="text-lg font-bold">Good to know</h2>
        <dl>
          {GOOD_TO_KNOW.map(([title, text]) => (
            <div key={title} className="border-b py-4 last:border-b-0 last:pb-0">
              <dt className="font-semibold">{title}</dt>
              <dd className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Link href="/" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
        Go to my vault
      </Link>
    </div>
  );
}
