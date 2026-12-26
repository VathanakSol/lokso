"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { deleteSpace } from "@/app/(vault)/shared/actions";
import { Field, FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useOpenVault } from "@/components/vault-provider";
import type { Space } from "@/lib/crypto/vault";
import { confirmsSpaceDeletion } from "./display";
import { plural } from "./health-panel";

/** For people who can manage the space. The server checks that again. */
export function DeleteSpace({ space, compact = false }: { space: Space; compact?: boolean }) {
  if (space.role !== "manage") return null;

  const dialog = (
    <Dialog modal>
      {compact ? (
        <DialogTrigger
          aria-label={`Delete space ${space.name}`}
          title="Delete space"
          render={
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-3 right-2 text-muted-foreground hover:bg-red-50 hover:text-red-700 sm:top-4"
            />
          }
        >
          <Trash2 aria-hidden />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button variant="destructive" className="h-10" />}>
          <Trash2 aria-hidden /> Delete space
        </DialogTrigger>
      )}
      <DialogContent>
        <DeleteForm space={space} fromHome={compact} />
      </DialogContent>
    </Dialog>
  );

  if (compact) return dialog;

  return (
    <section className="grid justify-items-start gap-3 rounded-[20px] border border-red-200 bg-card p-5 sm:p-6.5">
      <div>
        <h2 className="text-lg font-bold">Delete this space</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          This also deletes every password in it, including items in Trash, for everyone.
        </p>
      </div>
      {dialog}
    </section>
  );
}

export function DeleteForm({ space, fromHome }: { space: Space; fromHome: boolean }) {
  const router = useRouter();
  const { contents, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [typed, setTyped] = useState("");
  const confirmed = confirmsSpaceDeletion(space.name, typed);
  const inside = [...contents.items, ...contents.trash, ...contents.unreadableItems].filter(
    (item) => item.spaceId === space.id,
  ).length;
  const others = space.memberCount - 1;

  return (
    <form
      className="grid grid-cols-1 gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (!confirmed) return "That doesn’t match the space’s name.";
          const result = await deleteSpace(space.id);
          if (!result.ok) return result.error;
          toast.success("Space deleted");
          if (!fromHome) router.push("/shared");
          await refresh();
        });
      }}
    >
      <DialogHeader>
        <span className="grid size-11 place-items-center rounded-2xl bg-destructive/10 text-destructive">
          <Trash2 aria-hidden className="size-5" />
        </span>
        <DialogTitle className="[overflow-wrap:anywhere]">Delete {space.name}?</DialogTitle>
        <DialogDescription>
          This permanently deletes the space and its activity history for everyone.
          Private links will stop working.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1 rounded-[14px] bg-destructive/5 p-3.5">
        <strong className="text-destructive">This can’t be undone.</strong>
        <p>All items will be deleted, including those in Trash ({plural(inside, "item", "items")} total).</p>
        {others > 0 && <p>{plural(others, "other person", "other people")} will lose access.</p>}
        <p>Change any passwords people may have saved elsewhere before deleting this space.</p>
      </div>
      <Field
        label="Type the space’s name to confirm"
        hint={typed && !confirmed ? "Enter the name exactly as shown above." : undefined}
        disabled={pending}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <FormError>{error}</FormError>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
        <Button type="submit" variant="destructive" disabled={pending || !confirmed}>
          <Trash2 aria-hidden /> {pending ? "Deleting…" : "Delete space"}
        </Button>
      </DialogFooter>
    </form>
  );
}
