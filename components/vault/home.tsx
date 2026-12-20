"use client";

import { FileUp, LockKeyhole, Share2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ExpirationNotice } from "./expiration";
import { useOpenVault } from "@/components/vault-provider";
import { inOrder } from "@/lib/library";
import { useLibrary } from "./library";
import { cn } from "@/lib/utils";
import { COLORS, colorsFor, peopleIn, searchItems } from "./display";
import { HealthLine, HealthPanel, useHealth } from "./health-panel";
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
  const health = useHealth(items);

  const spaceNames = new Map(spaces.map((space) => [space.id, space.name]));
  const spaceName = (id: string) => spaceNames.get(id) ?? "";
  const colorOf = colorsFor(items);

  const matches = searchItems(items, spaceNames, query);
  const filtering = query.trim() !== "";
  const { state } = useLibrary();
  const favorites = inOrder(items, state.favorites);
  const recent = inOrder(items, state.recent);
  const shown = filtering ? matches : (recent.length ? recent : items).slice(0, RECENT);
  const title = filtering
    ? "Search results"
    : recent.length ? "Recently accessed" : "Your passwords";

  return (
    <div className="grid grid-cols-1 gap-6 sm:gap-8">
      <section className="grid grid-cols-1 gap-4.5">
        <h1 className="text-[26px] leading-tight font-extrabold tracking-tight break-words sm:text-[32px]">
          {greeting()}, {name.trim().split(/\s+/)[0]}
        </h1>
        <SearchBox value={query} onChange={setQuery} />
        <div className="flex flex-wrap gap-2">
          <MakePasswordDialog />
          <Link
            href="/shared"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-10")}
          >
            <Share2 aria-hidden className="max-sm:hidden" /> Share
          </Link>
          <Link
            href="/import"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-10")}
          >
            <FileUp aria-hidden className="max-sm:hidden" /> Import
            <span className="sr-only"> from a file</span>
          </Link>
        </div>
      </section>

      <SecurityAlerts />
      <ExpirationNotice items={items} />
      <HealthLine health={health} />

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
          {!filtering && favorites.length > 0 && (
            <section>
              <Heading title="Favorites">
                <Link href="/passwords?favorites=1" className="text-sm font-semibold text-primary hover:underline">
                  All favorites ({favorites.length})
                </Link>
              </Heading>
              <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3.5">
                {favorites.slice(0, RECENT).map(item => (
                  <ItemCard key={item.id} item={item} space={spaceName(item.spaceId)} color={colorOf.get(item.id)!} />
                ))}
              </ul>
            </section>
          )}
          <section>
            <Heading title={title}>
              {filtering ? (
                <Button
                  variant="link"
                  className="h-auto p-0 text-sm"
                  onClick={() => setQuery("")}
                >
                  Back to recent
                </Button>
              ) : items.length > shown.length ? (
                <Link
                  href="/passwords"
                  className="text-sm font-semibold text-primary hover:underline"
                >
                  See all {items.length}
                </Link>
              ) : null}
            </Heading>
            {shown.length ? (
              <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3.5">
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
                    No passwords yet.{" "}
                    <Link href="/add" className="font-semibold text-primary hover:underline">
                      Add your first one
                    </Link>{" "}
                    to see it here.{" "}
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
                      <Link
                        href={`/passwords?space=${space.id}`}
                        className={cn(
                          "grid w-full gap-2.5 rounded-[20px] p-4.5 outline-none hover:ring-2 hover:ring-violet-300 focus-visible:ring-3 focus-visible:ring-ring/50",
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
                      </Link>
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

        {/* On small screens HealthLine, near the top, takes the place of the panel. */}
        {items.length ? (
          <aside className="max-lg:hidden">
            <HealthPanel health={health} />
          </aside>
        ) : (
          <aside className="flex gap-3.5 rounded-[20px] bg-foreground p-5.5 text-white">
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
          </aside>
        )}
      </div>
    </div>
  );
}
