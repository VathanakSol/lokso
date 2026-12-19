"use client";

import { Search } from "lucide-react";
import { useEffect, useRef } from "react";

/** Search for passwords. Ctrl K or ⌘ K moves to it. */
export function SearchBox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-15 items-center gap-3 rounded-2xl border-[1.5px] border-input bg-card px-5 text-muted-foreground shadow-[0_4px_14px_rgba(76,29,149,.06)] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <Search className="size-5 shrink-0" aria-hidden />
      <input
        ref={input}
        type="search"
        aria-label="Search passwords"
        placeholder="Try “wifi”, “AWS” or “database”…"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[17px] text-foreground outline-none"
      />
      <kbd className="rounded-lg bg-muted px-2 py-1 font-sans text-xs font-semibold max-sm:hidden">
        Ctrl K
      </kbd>
    </div>
  );
}
