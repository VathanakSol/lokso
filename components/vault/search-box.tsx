"use client";

import { Search } from "lucide-react";
import type { Ref } from "react";

/** Search for passwords. Ctrl K or ⌘ K opens global search. */
export function SearchBox({
  value,
  onChange,
  inputRef,
}: {
  inputRef?: Ref<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="vault-search flex h-15 items-center gap-3 rounded-2xl border-[1.5px] border-input bg-card px-5 text-muted-foreground shadow-[0_4px_14px_rgba(76,29,149,.06)] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <Search className="size-5 shrink-0" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        aria-label="Search passwords"
        placeholder="Search passwords, spaces or usernames…"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[17px] text-foreground outline-none"
      />
      {!inputRef && <kbd className="rounded-lg bg-muted px-2 py-1 font-sans text-xs font-semibold max-sm:hidden">
        Ctrl K
      </kbd>}
    </div>
  );
}
