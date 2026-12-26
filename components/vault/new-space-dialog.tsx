"use client";

import { useState } from "react";
import { toast } from "sonner";
import { createSpace } from "@/app/(vault)/actions";
import { Field, FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useOpenVault } from "@/components/vault-provider";
import { sealNewSpace } from "@/lib/crypto/vault";

export function NewSpaceDialog({ primary = false }: { primary?: boolean } = {}) {
  const { userId, accountKey, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");

  async function save() {
    if (!name.trim()) return "Please give the space a name.";
    const { upload } = await sealNewSpace(name.trim(), accountKey, userId);
    const result = await createSpace(upload);
    if (!result.ok) return result.error;
    toast.success("Space created");
    setOpen(false);
    setName("");
    await refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={primary ? <Button /> : <Button variant="link" className="h-auto p-0 text-sm" />}>
        + New space
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New space</DialogTitle>
          <DialogDescription>
            A place to keep related passwords. Only you can see it until you add people.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void run(save);
          }}
        >
          <Field
            label="Name"
            placeholder="Production, Office, Databases…"
            autoComplete="off"
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <FormError>{error}</FormError>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create space"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
