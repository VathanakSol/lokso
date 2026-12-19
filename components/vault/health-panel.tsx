"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Item } from "@/lib/crypto/vault";
import { checkHealth, type Health, loadRater } from "@/lib/password-health";
import { cn } from "@/lib/utils";

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function ItemNames({ items }: { items: Item[] }) {
  const rest = items.length - 3;
  return (
    <>
      {items.slice(0, 3).map((item, index) => (
        <span key={item.id}>
          {index ? ", " : null}
          <Link href={`/items/${item.id}`} className="underline hover:text-primary">
            {item.name}
          </Link>
        </span>
      ))}
      {rest > 0 ? ` and ${rest} more` : null}
    </>
  );
}

export function ScoreRing({ score, large = false }: { score: number; large?: boolean }) {
  const color = score >= 80 ? "#16a34a" : score >= 50 ? "#d97706" : "#dc2626";
  return (
    <div
      role="img"
      aria-label={`Security score ${score} out of 100`}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full",
        large ? "size-30" : "size-19",
      )}
      style={{ background: `conic-gradient(${color} 0 ${score}%, var(--border) ${score}% 100%)` }}
    >
      <span
        className={cn(
          "grid place-content-center justify-items-center rounded-full bg-card leading-none font-extrabold",
          large ? "size-24 text-[32px]" : "size-15 text-[22px]",
        )}
      >
        {score}
        {large ? (
          <span className="mt-1 text-xs font-normal text-muted-foreground">of 100</span>
        ) : null}
      </span>
    </div>
  );
}

/** Null while the checker loads. */
export function useHealth(items: Item[]) {
  const [health, setHealth] = useState<Health | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    loadRater().then(
      (rate) => current && setHealth(checkHealth(items, rate)),
      () => current && setHealth("failed"),
    );
    return () => {
      current = false;
    };
  }, [items]);
  return health;
}

export function HealthPanel({ items }: { items: Item[] }) {
  const health = useHealth(items);

  if (health === "failed") return null;
  if (!health) return <Skeleton className="h-40 rounded-[20px]" />;

  const { score, weak, reused, old } = health;
  const problems = [
    {
      key: "weak",
      items: weak,
      title: plural(weak.length, "weak password", "weak passwords"),
      color: "bg-red-50",
    },
    {
      key: "reused",
      items: reused,
      title: plural(reused.length, "entry shares a password", "entries share a password"),
      color: "bg-amber-50",
    },
    {
      key: "old",
      items: old,
      title: plural(old.length, "password is over 90 days old", "passwords are over 90 days old"),
      color: "bg-muted",
    },
  ].filter((problem) => problem.items.length);

  return (
    <section className="grid gap-4 rounded-[20px] border bg-card p-5.5">
      <div className="flex items-center gap-4">
        <ScoreRing score={score} />
        <div>
          <h2 className="text-lg font-bold">
            {score >= 80 ? "Looking good" : score >= 50 ? "Could be safer" : "Needs attention"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {problems.length ? "Changing these will make you safer." : "Nothing to fix right now."}
          </p>
        </div>
      </div>
      {problems.length ? (
        <ul className="grid gap-2.5">
          {problems.map((problem) => (
            <li
              key={problem.title}
              className={cn("flex items-center gap-2 rounded-[14px] px-3.5 py-3 text-sm break-words", problem.color)}
            >
              <div className="min-w-0 flex-1">
                <strong className="block">{problem.title}</strong>
                <span className="text-muted-foreground">
                  <ItemNames items={problem.items} />
                </span>
              </div>
              <Link
                href={`/security#${problem.key}`}
                aria-label={`${problem.key === "old" ? "View" : "Fix"} ${problem.title}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {problem.key === "old" ? "View" : "Fix"}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <Link
        href="/security"
        className="justify-self-start text-sm font-semibold text-primary hover:underline"
      >
        Open the security check
      </Link>
    </section>
  );
}
