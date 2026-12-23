"use client";

import { ItemTypeIcon } from "./item-type-icon";
import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useOpenVault } from "@/components/vault-provider";
import { searchItems } from "./display";
import { SearchBox } from "./search-box";

export function QuickSearch() {
  const { contents } = useOpenVault();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (!open && document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      event.preventDefault();
      setOpen(true);
      input.current?.select();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);

  function toggle(next: boolean) {
    setOpen(next);
    if (!next) setQuery("");
  }
  const spaces = new Map(contents.spaces.map(space => [space.id, space.name]));
  const results = open ? searchItems(contents.items, spaces, query) : [];
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger render={<Button variant="outline" size="icon" aria-label="Quick search"
        aria-keyshortcuts="Control+k Meta+k" title="Quick search (Ctrl or ⌘ K)" />}>
        <Search aria-hidden />
      </DialogTrigger>
      <DialogContent initialFocus={input} className="max-w-lg" onKeyDown={event => {
        const links = [...event.currentTarget.querySelectorAll("a")];
        const index = links.findIndex(link => link === event.target);
        if (event.key === "Enter" && event.target === input.current && !event.nativeEvent.isComposing) {
          event.preventDefault();
          links[0]?.click();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const next = index + (event.key === "ArrowDown" ? 1 : -1);
          (links[next] ?? input.current)?.focus();
        }
      }}>
        <DialogTitle>Quick search</DialogTitle>
        <SearchBox value={query} onChange={setQuery} inputRef={input} />
        <div className="grid max-h-[45dvh] grid-cols-1 gap-1 overflow-y-auto">
          <p role="status" className="px-2 text-sm text-muted-foreground">
            {results.length ? (results.length > 30 ? "First 30 matches. Type more to narrow results." : "Use ↑ ↓ and Enter to open a password.") : "No matching passwords."}
          </p>
          {results.slice(0, 30).map(item => (
            <Link key={item.id} href={`/items/${item.id}`} prefetch={false} onClick={() => toggle(false)}
              className="search-match grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-xl px-3 py-2 hover:bg-muted focus-visible:bg-secondary">
              <span className="row-span-2 inline-flex text-muted-foreground">
                <ItemTypeIcon type={item.type} size={18} />
              </span>
              <span className="truncate font-semibold">{item.name}</span>
              <span className="truncate text-muted-foreground">
                {[item.environment, spaces.get(item.spaceId), item.username].filter(Boolean).join(" · ")}
              </span>
            </Link>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
