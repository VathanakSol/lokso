"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { ITEM_TYPES, type ItemType } from "@/lib/items";
import { colorsFor, searchItems } from "./display";
import { ItemCard } from "./item-card";
import { SearchBox } from "./search-box";

const SORTS = {
  name: "Name, A to Z",
  used: "Recently used",
  oldest: "Oldest password first",
};
type Sort = keyof typeof SORTS;

function Choose({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [value: string, text: string][];
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted-foreground">
        {label}
      </label>
      <Select id={id} value={value} options={options} onChange={onChange} className="w-full" />
    </div>
  );
}

/** Everything the user can open, with search and filters. */
export function Passwords({ firstSpaceId }: { firstSpaceId: string }) {
  const { contents } = useOpenVault();
  const { items, spaces } = contents;
  const [query, setQuery] = useState("");
  const [chosenSpace, setSpaceId] = useState(firstSpaceId);
  const [type, setType] = useState("");
  const [sort, setSort] = useState<Sort>("name");

  const spaceNames = new Map(spaces.map((space) => [space.id, space.name]));
  // The space may be gone, or the address may be wrong.
  const spaceId = spaceNames.has(chosenSpace) ? chosenSpace : "";
  const colorOf = colorsFor(items);
  const filtering = Boolean(query.trim() || spaceId || type);

  const shown = searchItems(items, spaceNames, query)
    .filter((item) => (!spaceId || item.spaceId === spaceId) && (!type || item.type === type))
    .sort((a, b) =>
      sort === "used"
        ? b.lastUsedAt - a.lastUsedAt
        : sort === "oldest"
          ? a.secretChangedAt - b.secretChangedAt
          : a.name.localeCompare(b.name, undefined, { numeric: true }),
    );

  const reset = filtering ? (
    <Button
      variant="link"
      className="h-auto p-0 text-sm"
      onClick={() => {
        setQuery("");
        setSpaceId("");
        setType("");
      }}
    >
      Show everything
    </Button>
  ) : null;

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 items-center gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_auto]">
        <h1 className="min-w-0 text-3xl font-extrabold tracking-tight break-words">
          {spaceNames.get(spaceId) ?? "Passwords"}
        </h1>
        <p className="text-muted-foreground">
          {spaceId ? "The passwords in this space." : "Everything you can open, in one place."}{" "}
          {spaceId ? (
            <Link
              href={`/shared/${spaceId}`}
              className="font-semibold text-primary hover:underline"
            >
              Who can see it?
            </Link>
          ) : null}
        </p>
        {items.length > 0 && (
          <Link
            href="/import"
            className={buttonVariants({
              variant: "outline",
              className: "mt-2 justify-self-start sm:col-start-2 sm:row-start-1 sm:row-span-2 sm:mt-0",
            })}
          >
            Import from a file
          </Link>
        )}
      </div>
      <SearchBox value={query} onChange={setQuery} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Choose
          label="Space"
          value={spaceId}
          onChange={setSpaceId}
          options={[["", "All spaces"], ...spaceNames]}
        />
        <Choose
          label="Kind"
          value={type}
          onChange={setType}
          options={[
            ["", "All kinds"],
            ...(Object.keys(ITEM_TYPES) as ItemType[]).map((each): [string, string] => [
              each,
              ITEM_TYPES[each].title,
            ]),
          ]}
        />
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <Choose
            label="Order"
            value={sort}
            onChange={(value) => setSort(value as Sort)}
            options={Object.entries(SORTS)}
          />
        </div>
      </div>
      <section className="grid grid-cols-1 gap-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p role="status" className="text-sm font-semibold text-muted-foreground">
            {shown.length} {shown.length === 1 ? "password" : "passwords"}
          </p>
          {shown.length ? reset : null}
        </div>
        {shown.length ? (
          <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((item) => (
              <ItemCard
                key={item.id}
                expanded
                item={item}
                space={spaceNames.get(item.spaceId) ?? ""}
                color={colorOf.get(item.id)!}
              />
            ))}
          </ul>
        ) : (
          <div className="grid justify-items-center gap-4 rounded-[20px] border border-dashed border-violet-300 bg-card p-8 text-center text-muted-foreground">
            <p>
              {items.length
                ? "Nothing matches. Try another word or show everything."
                : "No passwords yet. Add one, or bring them in from a file."}
            </p>
            {reset}
            {items.length ? null : (
              <div className="flex flex-wrap justify-center gap-2.5">
                <Link href="/add" className={buttonVariants()}>
                  Add a password
                </Link>
                <Link href="/import" className={buttonVariants({ variant: "outline" })}>
                  Import from a file
                </Link>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
