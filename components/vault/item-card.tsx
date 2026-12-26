"use client";

import { ItemTypeIcon } from "./item-type-icon";
import { motion } from "motion/react";
import { useCopyFeedback } from "./copy-feedback";
import Link from "next/link";
import { toast } from "sonner";
import { recordUse } from "@/app/(vault)/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { clearNote, copySecret } from "@/lib/clipboard";
import type { Item } from "@/lib/crypto/vault";
import { cn } from "@/lib/utils";
import { tagsOf } from "@/lib/library";
import { Favorite, useLibrary } from "./library";

/** `expanded` shows every detail, as on the Passwords page. Otherwise it is one short row. */
export function ItemCard({
  item,
  space,
  color,
  expanded = false,
  list = false,
}: {
  item: Item;
  space: string;
  color: string;
  expanded?: boolean;
  list?: boolean;
}) {
  const { icon, confirm } = useCopyFeedback();
  const { change } = useLibrary();
  // A server can have only an SSH key.
  const what = item.secret || !item.details?.sshKey ? "password" : "SSH key";
  async function copy() {
    try {
      await copySecret(item.secret || (item.details?.sshKey ?? ""));
    } catch {
      toast.error("Your browser blocked copying. Please try again.");
      return;
    }
    confirm();
    change({ type: "access", id: item.id });
    toast.success(what === "password" ? "Password copied" : "SSH key copied", {
      description: clearNote(),
    });
    // Only for the activity log, so a failure should not get in the way.
    recordUse(item.id, what === "password" ? "password_copied" : "key_copied").catch(() => {});
  }

  return (
    <motion.li layout="position" transition={{ layout: { duration: 0.18 } }} className={cn(expanded ? "vault-item" : "home-row", "grid min-w-0 grid-cols-1 content-between gap-3 p-4", expanded && "rounded-[20px] border bg-card", (list || !expanded) && "grid-cols-[minmax(0,1fr)_auto] items-center py-3", !expanded && "gap-1.5 px-3 sm:gap-5 sm:py-3.5 sm:pl-5 first:rounded-t-[20px] last:rounded-b-[20px] hover:bg-muted/50")}>
      <div className={cn("flex min-w-0 items-center gap-2", !expanded && "sm:gap-3")}>
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-[14px] font-extrabold",
            color,
          )}
        >
          <ItemTypeIcon type={item.type} />
        </span>
        <div className={cn("min-w-0 flex-1", !expanded && "grid grid-cols-1 items-center gap-y-0.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-4")}>
          <h3 className="truncate text-[15px] font-bold" title={item.name}>
            <Link href={`/items/${item.id}`} className="hover:text-primary hover:underline">
              {item.name}
            </Link>
          </h3>
          {item.environment && (
            <Badge
              variant={expanded ? "secondary" : "outline"}
              className={expanded ? undefined : "h-6 max-w-full px-2 text-xs text-muted-foreground max-sm:mt-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:max-w-32"}
            >
              {!expanded && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-violet-500" />}
              <span className="truncate" title={item.environment}>{item.environment}</span>
            </Badge>
          )}
          <p className="col-start-1 row-start-2 truncate text-[13px] text-muted-foreground">
            {expanded && !list ? (
              <>
                {space && <span className="block truncate">{space}</span>}
                {item.username && <span className="block truncate">{item.username}</span>}
              </>
            ) : (
              [space, item.username].filter(Boolean).join(" · ")
            )}
          </p>
          {expanded && item.tags && (
            <p className="truncate text-xs font-semibold text-primary">{tagsOf(item.tags).join(" · ")}</p>
          )}
        </div>
        {expanded && <Favorite item={item} />}
      </div>
      {expanded ? (
        <Button
          variant="secondary"
          size="sm"
          className={cn("rounded-full", list ? "justify-self-start" : "w-full")}
          onClick={copy}
        >
          {icon} <span className={list ? "max-sm:sr-only" : undefined}>Copy {what}</span>
          <span className="sr-only"> for {item.name}</span>
        </Button>
      ) : (
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="sm"
            className="rounded-full max-sm:size-10 max-sm:p-0"
            aria-label={`Copy ${what} for ${item.name}`}
            title={`Copy ${what}`}
            onClick={copy}
          >
            {icon} <span className="max-sm:hidden">Copy</span>
          </Button>
          <Favorite item={item} />
        </div>
      )}
    </motion.li>
  );
}
