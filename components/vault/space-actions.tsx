"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { loadSharing, renameSpace, type Sharing } from "@/app/(vault)/shared/actions";
import { Field, FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { sealSpaceName, type Space } from "@/lib/crypto/vault";
import { DeleteForm } from "./delete-space";
import { AddPersonForm } from "./space-sharing";

export type SpaceAction = { kind: "invite" | "rename" | "delete"; id: string };

export function SpaceActions({ action, close }: { action: SpaceAction; close: () => void }) {
  const { contents } = useOpenVault();
  const managed = contents.spaces.filter(space => space.role === "manage");
  const [id, setId] = useState(action.id);
  const space = managed.find(space => space.id === id);
  if (!managed.length || (id && !space)) return null;

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent>
        {action.kind === "invite" ? (
          <>
            <DialogHeader>
              <DialogTitle>Invite member</DialogTitle>
              <DialogDescription>
                Share every password in this space, including previous versions, with a teammate.
              </DialogDescription>
            </DialogHeader>
            <Select<string> aria-label="Space" value={id} onChange={setId}
              options={[["", "Choose a space"], ...managed.map(s => [s.id, s.name] as const)]} />
            {space && <Invite key={space.id + space.keyVersion} space={space} close={close} />}
          </>
        ) : space && (action.kind === "delete"
          ? <DeleteForm space={space} fromHome />
          : <Rename space={space} close={close} />)}
      </DialogContent>
    </Dialog>
  );
}

function Invite({ space, close }: { space: Space; close: () => void }) {
  const [sharing, setSharing] = useState<Sharing | null | undefined>();
  useEffect(() => {
    let current = true;
    void loadSharing(space.id).catch(() => null).then(data => {
      if (current) setSharing(data);
    });
    return () => { current = false; };
  }, [space.id]);
  if (sharing === undefined) return <p role="status">Loading members…</p>;
  if (!sharing) return <p role="alert">Couldn’t load members. Reopen this dialog to try again.</p>;
  return <AddPersonForm space={space} sharing={sharing} onAdded={close} />;
}

function Rename({ space, close }: { space: Space; close: () => void }) {
  const { refresh } = useOpenVault();
  const [name, setName] = useState(space.name);
  const { error, pending, run } = useSubmit();

  async function save() {
    if (!name.trim()) return "Enter a space name.";
    const result = await renameSpace(space.id, space.keyVersion, await sealSpaceName(space, name.trim()));
    if (!result.ok) return result.error;
    close();
    toast.success("Space renamed");
    await refresh();
  }

  return (
    <form className="grid grid-cols-1 gap-5" onSubmit={event => {
      event.preventDefault();
      void run(save);
    }}>
      <DialogHeader>
        <DialogTitle>Rename space</DialogTitle>
        <DialogDescription>Everyone in this space will see the new name.</DialogDescription>
      </DialogHeader>
      <Field label="Space name" autoComplete="off" maxLength={60} value={name}
        onChange={event => setName(event.target.value)} />
      <FormError>{error}</FormError>
      <Button type="submit" disabled={pending || !name.trim() || name.trim() === space.name}>
        {pending ? "Saving…" : "Save name"}
      </Button>
    </form>
  );
}
