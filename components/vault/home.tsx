"use client";

import { LockKeyhole, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { cn } from "@/lib/utils";
import { COLORS, colorsFor, peopleIn, searchItems } from "./display";
import { HealthPanel } from "./health-panel";
import { ItemCard } from "./item-card";
import { MakePasswordDialog } from "./make-password-dialog";
import { NewSpaceDialog } from "./new-space-dialog";
import { SearchBox } from "./search-box";
import { SecurityAlerts } from "./security-alerts";

const RECENT = 6;

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function Heading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="min-w-0 text-xl font-bold break-words">{title}</h2>
      {children}
    </div>
  );
}

export function Home({ name }: { name: string }) {
  const { contents } = useOpenVault();
  const { items, spaces, unreadable } = contents;
  const [query, setQuery] = useState("");
  const [spaceId, setSpaceId] = useState<string | null>(null);

  const spaceNames = new Map(spaces.map((space) => [space.id, space.name]));
  const spaceName = (id: string) => spaceNames.get(id) ?? "";
  const colorOf = colorsFor(items);

  const matches = searchItems(items, spaceNames, query).filter(
    (item) => !spaceId || item.spaceId === spaceId,
  );
  const filtering = query.trim() !== "" || spaceId !== null;
  const shown = filtering ? matches : matches.slice(0, RECENT);
  const title = spaceId
    ? spaceName(spaceId)
    : filtering
      ? "Search results"
      : "Recently used";

  return (
    <div className="grid grid-cols-1 gap-8">
      <section className="grid grid-cols-1 gap-4.5">
        <div className="grid grid-cols-1 gap-1.5">
          <h1 className="text-[32px] leading-tight font-extrabold tracking-tight break-words">
            {greeting()}, {name}
          </h1>
          <p className="text-[17px] text-muted-foreground">
            What do you need today? Search for any system, account or key.
          </p>
        </div>
        <SearchBox value={query} onChange={setQuery} />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <Link href="/add" className={buttonVariants({ variant: "secondary" })}>
            <Plus aria-hidden /> Add a password
          </Link>
          <MakePasswordDialog />
          <Link href="/shared" className={buttonVariants({ variant: "outline" })}>
            Share safely with someone
          </Link>
          <Link href="/import" className={buttonVariants({ variant: "outline" })}>
            Import from a file
          </Link>
        </div>
      </section>

      <SecurityAlerts />

      {contents.pending.length ? (
        <p className="rounded-[14px] border border-violet-300 bg-card px-4 py-3 text-sm">
          <strong>{contents.pending[0].sender.name}</strong>
          {contents.pending.length > 1 ? " and others" : ""} shared passwords with you.{" "}
          <Link href="/shared" className="font-semibold text-primary hover:underline">
            Open them
          </Link>
        </p>
      ) : null}

      {unreadable > 0 ? (
        <p role="alert" className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm">
          {unreadable === 1 ? "One entry" : `${unreadable} entries`} couldn’t be opened. Nothing was
          deleted.
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid grid-cols-1 gap-8">
          <section>
            <Heading title={title}>
              {spaceId ? (
                <Link
                  href={`/shared/${spaceId}`}
                  className="mr-auto text-sm font-semibold text-primary hover:underline"
                >
                  Who can see it?
                </Link>
              ) : null}
              {filtering ? (
                <Button
                  variant="link"
                  className="h-auto p-0 text-sm"
                  onClick={() => {
                    setQuery("");
                    setSpaceId(null);
                  }}
                >
                  Back to recent
                </Button>
              ) : items.length > RECENT ? (
                <Link
                  href="/passwords"
                  className="text-sm font-semibold text-primary hover:underline"
                >
                  See all {items.length}
                </Link>
              ) : null}
            </Heading>
            {shown.length ? (
              <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-2 min-[70rem]:grid-cols-3">
                {shown.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    space={spaceName(item.spaceId)}
                    color={colorOf.get(item.id)!}
                  />
                ))}
              </ul>
            ) : (
              <p className="rounded-[20px] border border-dashed border-violet-300 bg-card p-8 text-center text-muted-foreground">
                {filtering ? (
                  "Nothing matches. Try another word."
                ) : (
                  <>
                    No passwords yet. Add your first one to see it here.{" "}
                    <Link href="/welcome" className="font-semibold text-primary hover:underline">
                      How to get started
                    </Link>
                  </>
                )}
              </p>
            )}
          </section>

          <section>
            <Heading title="Your spaces">
              <NewSpaceDialog />
            </Heading>
            {spaces.length ? (
              <ul className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
                {spaces.map((space, index) => {
                  const total = items.filter((item) => item.spaceId === space.id).length;
                  return (
                    <li key={space.id} className="min-w-0">
                      <button
                        type="button"
                        aria-pressed={spaceId === space.id}
                        onClick={() => setSpaceId(spaceId === space.id ? null : space.id)}
                        className={cn(
                          "grid w-full gap-2.5 rounded-[20px] p-4.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-primary",
                          COLORS[index % COLORS.length],
                        )}
                      >
                        <span className="text-[13px] font-bold">
                          {total} {total === 1 ? "item" : "items"}
                        </span>
                        <strong className="truncate text-[17px] text-foreground">
                          {space.name}
                        </strong>
                        <span className="text-[13px] text-foreground/75">{peopleIn(space)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                Spaces keep related passwords together. You’ll pick one when you add a password.
              </p>
            )}
          </section>
        </div>

        <aside className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-1">
          {items.length ? <HealthPanel items={items} /> : null}
          <section className="flex gap-3.5 rounded-[20px] bg-foreground p-5.5 text-white only:col-span-full">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary">
              <LockKeyhole className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-[15px] font-bold">Only people you choose can read it</h2>
              <p className="mt-1.5 text-sm leading-normal text-[#d4d1e3]">
                Everything is locked on your device before it is saved. Not even our servers can see
                it.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
