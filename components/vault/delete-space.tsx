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
import { plural } from "./health-panel";

/** For people who can manage the space. The server checks that again. */
export function DeleteSpace({ space }: { space: Space }) {
  return (
    <section className="grid justify-items-start gap-3 rounded-[20px] border border-red-200 bg-card p-5 sm:p-6.5">
      <div>
        <h2 className="text-lg font-bold">Delete this space</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          This also deletes every password in it, including items in Trash, for everyone.
        </p>
      </div>
      <Dialog>
        <DialogTrigger render={<Button variant="destructive" className="h-10" />}>
          <Trash2 aria-hidden /> Delete space
        </DialogTrigger>
        <DialogContent>
          <DeleteForm space={space} />
        </DialogContent>
      </Dialog>
    </section>
  );
}

function DeleteForm({ space }: { space: Space }) {
  const router = useRouter();
  const { contents, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [typed, setTyped] = useState("");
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
          if (typed.trim() !== space.name.trim()) return "That doesn’t match the space’s name.";
          const result = await deleteSpace(space.id);
          if (!result.ok) return result.error;
          toast.success("Space deleted");
          router.push("/shared");
          await refresh();
        });
      }}
    >
      <DialogHeader>
        <DialogTitle className="[overflow-wrap:anywhere]">Delete {space.name}?</DialogTitle>
        <DialogDescription>
          {inside ? `${plural(inside, "password", "passwords")} will be deleted. ` : ""}
          {others > 0 ? `${plural(others, "other person", "other people")} will lose access. ` : ""}
          Private links to its passwords stop working. This can’t be undone.
        </DialogDescription>
      </DialogHeader>
      <p className="rounded-[14px] bg-amber-50 p-3.5 text-sm">
        The space’s activity history goes away too. If someone who saw these passwords shouldn’t
        have them any more, change them on the sites themselves first.
      </p>
      <Field
        label="Type the space’s name to confirm"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <FormError>{error}</FormError>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Keep it</DialogClose>
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? "Deleting…" : "Delete for good"}
        </Button>
      </DialogFooter>
    </form>
  );
}
