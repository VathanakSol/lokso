"use client";

import { FileUp, Folder, Plus, LockKeyhole, Share2 } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ExpirationNotice } from "./expiration";
import { useOpenVault } from "@/components/vault-provider";
import { homeList } from "@/lib/library";
import { useLibrary } from "./library";
import { cn } from "@/lib/utils";
import { COLORS, colorsFor, peopleIn, searchItems } from "./display";
import { HealthPanel, useHealth } from "./health-panel";
import { DeleteSpace } from "./delete-space";
import { ItemCard } from "./item-card";
import { MakePasswordDialog } from "./make-password-dialog";
import { NewSpaceDialog } from "./new-space-dialog";
import { SearchBox } from "./search-box";
import { SecurityAlerts } from "./security-alerts";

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
  const [showFavorites, setShowFavorites] = useState(false);
  const recent = homeList(items, state, false);
  const preview = showFavorites ? homeList(items, state, true) : recent;
  const shown = filtering ? matches : preview.items;
  const total = preview.total;
  const labels = [recent.label, "Favorites"];

  return (
    <div className="grid grid-cols-1 gap-6 sm:gap-8">
      <section className="grid grid-cols-1 gap-4.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="min-w-0 text-[26px] leading-tight font-extrabold tracking-tight break-words sm:text-[32px]">
            {greeting()}, {name.trim().split(/\s+/)[0]}
          </h1>
          <Link href="/add" className={buttonVariants()}>
            <Plus aria-hidden /> Add password
          </Link>
        </div>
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

      {!filtering && (
        <section>
          <Heading title="Your spaces">
            <NewSpaceDialog />
          </Heading>
          {spaces.length ? (
            <ul className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
              {spaces.map((space, index) => {
                const total = items.filter((item) => item.spaceId === space.id).length;
                return (
                  <li key={space.id} className="space-card relative min-w-0">
                    <Link
                      href={`/passwords?space=${space.id}`}
                      className="grid h-full grid-cols-1 gap-3 rounded-[20px] border bg-card p-3 outline-none hover:border-violet-300 focus-visible:ring-3 focus-visible:ring-ring/50 sm:p-4"
                    >
                      <div className={cn(
                        "flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3",
                        space.role === "manage" && "sm:pr-9",
                      )}>
                        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", COLORS[index % COLORS.length])}>
                          <Folder aria-hidden className="size-5" />
                        </span>
                        <strong className="truncate text-[17px]" title={space.name}>{space.name}</strong>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[13px]">
                        <span className="font-semibold">{total} {total === 1 ? "item" : "items"}</span>
                        <span className="text-muted-foreground">{peopleIn(space)}</span>
                      </div>
                    </Link>
                    <DeleteSpace space={space} compact />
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
      )}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            {filtering ? (
              <h2 className="text-xl font-bold">Search results</h2>
            ) : (
              <div role="group" aria-label="Password list" className="flex flex-wrap gap-4">
                {labels.map((label, index) => {
                  const selected = showFavorites === (index === 1);
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setShowFavorites(index === 1)}
                      className="relative cursor-pointer py-2 font-bold text-muted-foreground hover:text-foreground aria-pressed:text-foreground sm:text-xl"
                    >
                      {label}
                      {selected && (
                        <motion.span layoutId="home-list" aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary" transition={{ duration: 0.18 }} />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {filtering ? (
              <Button
                variant="link"
                className="h-auto p-0 text-sm"
                onClick={() => setQuery("")}
              >
                Clear search
              </Button>
            ) : total > shown.length ? (
              <Link
                href={showFavorites ? "/passwords?favorites=1" : "/passwords"}
                className="text-sm font-semibold text-primary hover:underline"
              >
                See all {total}
              </Link>
            ) : null}
          </div>
          {shown.length ? (
            <ul className="grid grid-cols-1 divide-y rounded-[20px] border bg-card">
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
              ) : showFavorites ? (
                "Star a password to see it here."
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

        {items.length ? (
          <aside>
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
