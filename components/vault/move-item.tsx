"use client";

import { FolderInput } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { moveItem } from "@/app/(vault)/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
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
import { dataOf, type Item, sealItem, type Space } from "@/lib/crypto/vault";
import { SpaceChoice, useSpaceChoice } from "./space-choice";

export function MoveItem({ item, space }: { item: Item; space: Space }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" className="h-10" />}>
        <FolderInput aria-hidden /> Move
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {open ? <MoveForm item={item} space={space} onDone={() => setOpen(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function MoveForm({ item, space, onDone }: { item: Item; space: Space; onDone: () => void }) {
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const choice = useSpaceChoice(space.id);

  async function move() {
    const target = await choice.findOrMake();
    if (typeof target === "string") return target;
    const { id, spaceId, keyVersion, encryptedData } = await sealItem(dataOf(item), target, item.id);
    const result = await moveItem({ id, spaceId, keyVersion, encryptedData, updatedAt: item.updatedAt });
    if (!result.ok) {
      void refresh();
      return result.error;
    }
    toast.success("Password moved");
    onDone();
    await refresh();
  }

  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run(move);
      }}
    >
      <DialogHeader>
        <DialogTitle className="break-words">Move {item.name}</DialogTitle>
        <DialogDescription className="break-words">
          Everything in it moves too, including old passwords. Its private links stop working, and
          its activity so far stays with {space.name}.
        </DialogDescription>
      </DialogHeader>
      <SpaceChoice
        state={choice}
        legend="Where should it go? Everyone in that space can see it, with its old passwords."
      />
      {space.memberCount > 1 ? (
        <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm break-words">
          People who are only in {space.name} can’t open it any more, but they may have kept the
          password. If they shouldn’t have it, change it on the site too.
        </p>
      ) : null}
      <FormError>{error}</FormError>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Keep it here</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? "Moving…" : "Move it"}
        </Button>
      </DialogFooter>
    </form>
  );
}
