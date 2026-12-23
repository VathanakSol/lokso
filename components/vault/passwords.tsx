"use client";

import { LayoutGrid, List } from "lucide-react";
import { tagsOf } from "@/lib/library";
import { useLibrary } from "./library";
import Link from "next/link";
import { useId, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { environments } from "@/lib/item-details";
import { ITEM_TYPES, type ItemType } from "@/lib/items";
import { colorsFor, searchItems } from "./display";
import { ItemCard } from "./item-card";
import { Trash } from "./trash";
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
export function Passwords({ firstSpaceId, favoritesOnly }: { firstSpaceId: string; favoritesOnly: boolean }) {
  const { contents } = useOpenVault();
  const { items, spaces } = contents;
  const [query, setQuery] = useState("");
  const [chosenSpace, setSpaceId] = useState(firstSpaceId);
  const [environment, setEnvironment] = useState("");
  const [type, setType] = useState("");
  const { state, change } = useLibrary();
  const [collection, setCollection] = useState(favoritesOnly ? "favorites" : "");
  const [tag, setTag] = useState("");
  const tags = tagsOf(items.map(item => item.tags).join(",")).sort((a, b) => a.localeCompare(b));
  const recent = new Map(state.recent.map((id, i) => [id, i]));
  const favorites = new Set(state.favorites);
  const [sort, setSort] = useState<Sort>("name");

  const spaceNames = new Map(spaces.map((space) => [space.id, space.name]));
  // The space may be gone, or the address may be wrong.
  const spaceId = spaceNames.has(chosenSpace) ? chosenSpace : "";
  const colorOf = colorsFor(items);
  const filtering = Boolean(query.trim() || spaceId || type || environment || tag || collection);

  const shown = searchItems(items, spaceNames, query)
    .filter((item) => !environment || item.environment === environment)
    .filter((item) => (!spaceId || item.spaceId === spaceId) && (!type || item.type === type))
    .filter(item => !tag || tagsOf(item.tags).some(value => value.toLowerCase() === tag))
    .filter(item => collection === "favorites" ? favorites.has(item.id)
      : collection === "recent" ? recent.has(item.id) : true)
    .sort((a, b) =>
      sort === "used"
        ? (recent.get(a.id) ?? Infinity) - (recent.get(b.id) ?? Infinity) || b.lastUsedAt - a.lastUsedAt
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
        setEnvironment("");
        setType("");
        setTag("");
        setCollection("");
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
        <div className="mt-2 flex flex-wrap gap-2 sm:col-start-2 sm:row-start-1 sm:row-span-2 sm:mt-0">
          <Trash spaceId={spaceId} />
          {items.length > 0 && (
            <Link href="/import" className={buttonVariants({ variant: "outline" })}>
              Import from a file
            </Link>
          )}
        </div>
      </div>
      <SearchBox value={query} onChange={setQuery} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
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
        <Choose
          label="Environment"
          value={environment}
          onChange={setEnvironment}
          options={[["", "All environments"], ...environments.map((name): [string, string] => [name, name])]}
        />
        <Choose label="Tag" value={tag} onChange={setTag}
          options={[["", "All tags"], ...tags.map((value): [string, string] => [value.toLowerCase(), value])]} />
        <Choose label="Collection" value={collection} onChange={value => {
          setCollection(value);
          if (value === "recent") setSort("used");
        }} options={[["", "All passwords"], ["favorites", "Favorites"], ["recent", "Recently accessed"]]} />
        <div className="min-w-0">
          <Choose
            label="Order"
            value={sort}
            onChange={(value) => setSort(value as Sort)}
            options={Object.entries(SORTS)}
          />
        </div>
      </div>
      <section className="grid grid-cols-1 gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm font-semibold text-muted-foreground">
            {shown.length} {shown.length === 1 ? "password" : "passwords"}
          </p>
          {shown.length ? reset : null}
          <div role="group" aria-label="Password view" className="ml-auto flex gap-1">
            <Button size="icon-sm" variant={state.list ? "ghost" : "secondary"} aria-label="Grid view"
              aria-pressed={!state.list} onClick={() => change({ type: "layout", list: false })}>
              <LayoutGrid aria-hidden />
            </Button>
            <Button size="icon-sm" variant={state.list ? "secondary" : "ghost"} aria-label="List view"
              aria-pressed={state.list} onClick={() => change({ type: "layout", list: true })}>
              <List aria-hidden />
            </Button>
          </div>
        </div>
        {shown.length ? (
          <ul className={state.list ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"}>
            {shown.map((item) => (
              <ItemCard
                key={item.id}
                list={state.list}
                expanded
                item={item}
                space={spaceNames.get(item.spaceId) ?? ""}
                color={colorOf.get(item.id)!}
              />
            ))}
          </ul>
        ) : (
          <div className="vault-empty grid justify-items-center gap-4 rounded-[20px] border border-dashed border-violet-300 bg-card p-8 text-center text-muted-foreground">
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
