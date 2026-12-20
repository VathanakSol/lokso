"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Item } from "@/lib/crypto/vault";
import { reminders } from "@/lib/versions";

export function useReminders(items: Item[]) {
  const [day, setDay] = useState(() => new Date());
  useEffect(() => {
    const update = () => {
      const now = new Date();
      setDay(old => old.toDateString() === now.toDateString() ? old : now);
    };
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return reminders(items, day);
}

export function ExpirationNotice({ items }: { items: Item[] }) {
  const due = useReminders(items);
  if (!due.length) return null;
  const first = due[0];
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-amber-50 px-4 py-3 text-sm">
      <div className="min-w-0 flex-[1_1_15rem]">
        <h2 className="font-bold">Expiration reminders ({due.length})</h2>
        <p className="truncate">{first.message} · {first.item.name} · {first.date}</p>
      </div>
      <Link className="font-semibold text-primary hover:underline" href="/security#expiration">
        Review in Security →
      </Link>
    </section>
  );
}
