"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { changeTrash } from "@/app/(vault)/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { useOpenVault } from "@/components/vault-provider";
import type { Item } from "@/lib/crypto/vault";
import { ItemTypeIcon } from "./item-type-icon";

export function Trash({ spaceId }: { spaceId: string }) {
  const { contents } = useOpenVault();
  const managed = new Map(contents.spaces
    .filter(space => space.role === "manage" && (!spaceId || spaceId === space.id))
    .map(space => [space.id, space.name]));
  if (!managed.size) return null;
  const items = contents.trash.filter(item => managed.has(item.spaceId));
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <Trash2 aria-hidden /> Trash ({items.length})
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Trash</DialogTitle>
          <DialogDescription>
            Items stay here until you restore them, permanently delete them or delete their space.
            Restoring gives current space members access again. Revoked links stay revoked.
          </DialogDescription>
        </DialogHeader>
        {items.length ? (
          <ul className="divide-y">
            {items.map(item => (
              <TrashRow key={item.id} item={item} space={managed.get(item.spaceId)!} />
            ))}
          </ul>
        ) : <p role="status">Trash is empty.</p>}
      </DialogContent>
    </Dialog>
  );
}

function TrashRow({ item, space }: { item: Item; space: string }) {
  const { refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [confirming, setConfirming] = useState(false);
  const submit = (operation: "restore" | "purge") => run(async () => {
    const result = await changeTrash(item.id, item.updatedAt, operation);
    if (!result.ok) return result.error;
    toast.success(operation === "restore" ? "Password restored" : "Password permanently deleted");
    await refresh();
  });
  return (
    <li className="flex flex-wrap items-center gap-3 py-4">
      <ItemTypeIcon type={item.type} />
      <div className="min-w-0 flex-[1_1_12rem] [overflow-wrap:anywhere]">
        <p className="font-bold">{item.name}</p>
        <p className="text-muted-foreground">
          {[space, item.environment, new Date(item.updatedAt).toLocaleDateString()].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={() => submit("restore")}>
          Restore<span className="sr-only"> {item.name}</span>
        </Button>
        <Dialog open={confirming} onOpenChange={setConfirming}>
          <DialogTrigger disabled={pending} render={<Button variant="outline" size="sm" />}>
            Delete forever<span className="sr-only"> {item.name}</span>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Permanently delete {item.name}?</DialogTitle>
              <DialogDescription>This removes the password from {space} forever. You can’t undo this.</DialogDescription>
            </DialogHeader>
            <FormError>{error}</FormError>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button variant="destructive" disabled={pending} onClick={() => submit("purge")}>
                Delete forever
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {!confirming && <FormError>{error}</FormError>}
    </li>
  );
}
