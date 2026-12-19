"use client";

import { Copy } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { recordUse } from "@/app/(vault)/actions";
import { Button } from "@/components/ui/button";
import { clearNote, copySecret } from "@/lib/clipboard";
import type { Item } from "@/lib/crypto/vault";
import { cn } from "@/lib/utils";
import { initials } from "./display";

export function ItemCard({
  item,
  space,
  color,
  expanded = false,
}: {
  item: Item;
  space: string;
  color: string;
  expanded?: boolean;
}) {
  async function copy() {
    try {
      await copySecret(item.secret);
    } catch {
      toast.error("Your browser blocked copying. Please try again.");
      return;
    }
    toast.success("Password copied", {
      description: clearNote(),
    });
    // Only for the activity log, so a failure should not get in the way.
    recordUse(item.id, "password_copied").catch(() => {});
  }

  return (
    <li className="grid grid-cols-1 content-between gap-3 rounded-[20px] border bg-card p-4">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-[14px] font-extrabold",
            color,
          )}
        >
          {initials(item.name)}
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-bold" title={item.name}>
            <Link href={`/items/${item.id}`} className="hover:text-primary hover:underline">
              {item.name}
            </Link>
          </h3>
          <p className="truncate text-[13px] text-muted-foreground">
            {expanded ? (
              <>
                {space && <span className="block truncate">{space}</span>}
                {item.username && <span className="block truncate">{item.username}</span>}
              </>
            ) : (
              [space, item.username].filter(Boolean).join(" · ")
            )}
          </p>
        </div>
      </div>
      <Button
        variant="secondary"
        size="sm"
        className={cn("rounded-full", expanded ? "w-full" : "justify-self-start")}
        onClick={copy}
      >
        <Copy aria-hidden /> Copy password
        <span className="sr-only"> for {item.name}</span>
      </Button>
    </li>
  );
}
