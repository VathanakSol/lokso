"use client";

import { ArrowRight, Clock3, Copy, ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import type { Health } from "@/lib/password-health";
import { cn } from "@/lib/utils";
import { searchItems } from "./display";
import { ItemTypeIcon } from "./item-type-icon";

const categories = [
  { key: "weak", label: "Weak", icon: ShieldAlert, color: "bg-red-50 text-red-700" },
  { key: "reused", label: "Reused", icon: Copy, color: "bg-orange-50 text-orange-800" },
  { key: "old", label: "Old", icon: Clock3, color: "bg-amber-50 text-amber-800" },
  { key: "strong", label: "Strong", icon: ShieldCheck, color: "bg-green-50 text-green-800" },
] as const;

export type HealthFilter = (typeof categories)[number]["key"] | "all";

export function HealthCards({ health, review }: {
  health: Health;
  review: (filter: HealthFilter) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {categories.map(({ key, label, icon: Icon, color }) => (
        <button key={key} type="button" onClick={() => review(key)}
          className="space-card grid cursor-pointer gap-3 rounded-[20px] border bg-card p-4 text-left outline-none hover:border-violet-300 hover:shadow-sm focus-visible:ring-3 focus-visible:ring-ring/50 sm:p-5">
          <span className="flex items-center gap-2 font-semibold">
            <span className={cn("grid size-9 place-items-center rounded-xl", color)}>
              <Icon aria-hidden className="size-5" />
            </span>
            {label}
          </span>
          <strong className="text-3xl tabular-nums">{health[key].length}</strong>
          <span className="flex items-center justify-between text-sm font-semibold text-primary">
            View details <ArrowRight aria-hidden className="size-4" />
          </span>
        </button>
      ))}
    </div>
  );
}

export function PasswordHealth({ health, filter, onFilter }: {
  health: Health;
  filter: HealthFilter;
  onFilter: (filter: HealthFilter) => void;
}) {
  const { contents } = useOpenVault();
  const [query, setQuery] = useState("");
  const [space, setSpace] = useState("");
  const names = new Map(contents.spaces.map(s => [s.id, s.name]));
  const selected = names.has(space) ? space : "";
  const groups = categories.map(category => ({
    ...category, ids: new Set(health[category.key].map(item => item.id)),
  }));
  const active = groups.find(group => group.key === filter);
  const rows = searchItems(contents.items.filter(item => item.secret &&
    (!selected || item.spaceId === selected) && (!active || active.ids.has(item.id))), names, query);

  return (
    <section className="grid grid-cols-1 gap-4 rounded-[20px] border bg-card p-4 sm:p-6">
      <div>
        <h2 className="text-xl font-bold">Password health</h2>
        <p className="mt-1 text-muted-foreground">
          Old passwords are over 90 days old. Strong passwords passed all three local checks.
          The separate leak check is on Overview.
        </p>
      </div>
      <div role="group" aria-label="Filter by password health" className="flex flex-wrap gap-2">
        {[{ key: "all" as const, label: "All" }, ...categories].map(({ key, label }) => (
          <Button key={key} size="sm" variant={filter === key ? "secondary" : "outline"}
            aria-pressed={filter === key} onClick={() => onFilter(key)}>
            {label} {key === "all" ? health.checked : health[key].length}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <Input type="search" aria-label="Search passwords" placeholder="Search passwords…"
          value={query} onChange={event => setQuery(event.target.value)} />
        <Select<string> aria-label="Filter by space" value={selected} onChange={setSpace}
          options={[["", "All spaces"], ...names]} />
      </div>
      <p role="status" className={rows.length ? "sr-only" : "py-6 text-center text-muted-foreground"}>
        {rows.length ? `${rows.length} results` : health.checked ? "No passwords match these filters." : "No passwords to check yet."}
      </p>
      {rows.length > 0 && (
        <table className="w-full table-fixed text-left max-md:block">
          <thead className="text-xs text-muted-foreground max-md:sr-only">
            <tr className="border-b">
              <th className="w-[35%] py-3">Password</th>
              <th className="w-[21%]">Space</th>
              <th>Status</th>
              <th className="w-24 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y max-md:block">
            {rows.map(item => {
              const statuses = groups.filter(group => group.ids.has(item.id));
              const action = statuses.some(s => s.key !== "strong") &&
                contents.spaces.some(s => s.id === item.spaceId && s.role !== "view") ? "Update" : "Open";
              return (
                <tr key={item.id} className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-2 max-md:py-4">
                  <td className="min-w-0 pr-2 md:py-4">
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary max-sm:hidden">
                        <ItemTypeIcon type={item.type} />
                      </span>
                      <div className="min-w-0">
                        <strong className="block truncate" title={item.name}>{item.name}</strong>
                        <span className="block truncate text-muted-foreground">{item.username}</span>
                      </div>
                    </div>
                  </td>
                  <td className="truncate pr-2 max-md:col-start-1">{names.get(item.spaceId)}</td>
                  <td className="max-md:col-span-2">
                    <div className="flex flex-wrap gap-1">
                      {statuses.map(({ key, label, color }) => <Badge key={key} className={color}>{label}</Badge>)}
                    </div>
                  </td>
                  <td className="text-right max-md:col-start-2 max-md:row-span-2 max-md:row-start-1">
                    <Link href={`/items/${item.id}`} aria-label={`${action} ${item.name}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}>{action}</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
