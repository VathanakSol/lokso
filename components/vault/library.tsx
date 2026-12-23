"use client";

import { Star } from "lucide-react";
import { createContext, use, useEffect, useReducer } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import { decrypt, encrypt } from "@/lib/crypto/keys";
import { changeLibrary, emptyLibrary, type Library, type Change } from "@/lib/library";

const Context = createContext<{ state: Library; change: React.Dispatch<Change> } | null>(null);

export function useLibrary() {
  const value = use(Context);
  if (!value) throw new Error("Missing library");
  return value;
}

type State = { state: Library; pending: Change[] | null };
function reducer(current: State, action: Change | { type: "load"; data: Library }): State {
  if (action.type === "load") {
    if (!current.pending) return current;
    return { state: current.pending.reduce(changeLibrary, action.data), pending: null };
  }
  return {
    state: changeLibrary(current.state, action),
    pending: current.pending && [...current.pending, action],
  };
}

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const { userId, accountKey } = useOpenVault();
  const key = "lokso-library:" + userId;
  const [{ state, pending }, change] = useReducer(reducer, { state: emptyLibrary, pending: [] });
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const stored = localStorage.getItem(key);
      if (!stored) return emptyLibrary;
      const bytes = await decrypt(accountKey, stored, "library", userId);
      return JSON.parse(new TextDecoder().decode(bytes)) as Library;
    }
    load().catch(() => emptyLibrary).then(data => {
      if (!cancelled) change({ type: "load", data });
    });
    return () => { cancelled = true; };
  }, [accountKey, key, userId]);

  useEffect(() => {
    if (pending) return;
    let cancelled = false;
    const bytes = new TextEncoder().encode(JSON.stringify(state));
    encrypt(accountKey, bytes, "library", userId).then(value => {
      if (!cancelled) localStorage.setItem(key, value);
    }).catch(() => {
      if (!cancelled) toast.error("Couldn’t save your favorites and recent items on this browser.");
    });
    return () => { cancelled = true; };
  }, [accountKey, key, userId, state, pending]);

  return <Context value={{ state, change }}>{children}</Context>;
}

export function Favorite({ item }: { item: { id: string; name: string } }) {
  const { state, change } = useLibrary();
  const active = state.favorites.includes(item.id);
  return (
    <Button variant="ghost" size="icon-sm" aria-label={"Favorite " + item.name}
      aria-pressed={active} title={active ? "Remove from favorites" : "Add to favorites"}
      onClick={() => change({ type: "favorite", id: item.id })}>
      <Star aria-hidden className={active ? "favorite-star fill-current text-primary" : "text-muted-foreground"} />
    </Button>
  );
}
