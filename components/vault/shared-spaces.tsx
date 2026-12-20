"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { removeMember } from "@/app/(vault)/shared/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOpenVault } from "@/components/vault-provider";
import type { PendingShare } from "@/lib/crypto/vault";
import { cn } from "@/lib/utils";
import { COLORS, initials, peopleIn } from "./display";
import { MemberAccess } from "./member-access";
import { NewSpaceDialog } from "./new-space-dialog";
import { ConfirmPersonDialog, MySafetyCode, type Teammate } from "./safety-code";

export function SharedSpaces() {
  const { contents, refresh } = useOpenVault();
  const { spaces, pending } = contents;
  const [checking, setChecking] = useState<Teammate | null>(null);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1.5">
        <h1 className="text-3xl font-extrabold tracking-tight">Shared</h1>
        <p className="text-muted-foreground">Choose a space to see who can use its passwords.</p>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <div className="grid min-w-0 flex-[999_1_min(100%,520px)] gap-6">
          {pending.length ? (
            <section className="grid gap-4 rounded-[20px] border border-violet-300 bg-card p-6">
              <h2 className="text-lg font-bold">Waiting for you</h2>
              <ul className="grid gap-4">
                {pending.map((share) => (
                  <Pending
                    key={share.spaceId}
                    share={share}
                    onOpen={() => setChecking(share.sender)}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          <section className="rounded-[20px] border bg-card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold">Your spaces</h2>
              <NewSpaceDialog />
            </div>
            {spaces.length ? (
              <ul className="mt-2">
                {spaces.map((space, index) => (
                  <li key={space.id} className="border-b last:border-b-0">
                    <Link
                      href={`/shared/${space.id}`}
                      className="flex flex-wrap items-center gap-3.5 rounded-lg py-3 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-11 shrink-0 items-center justify-center rounded-[14px] font-extrabold",
                          COLORS[index % COLORS.length],
                        )}
                      >
                        {initials(space.name)}
                      </span>
                      <span className="min-w-30 flex-1">
                        <strong className="block truncate text-[15px]">{space.name}</strong>
                        <span className="text-[13px] text-muted-foreground">
                          {peopleIn(space)} · You can {space.role}
                        </span>
                      </span>
                      {space.needsNewKey && space.role === "manage" ? (
                        <Badge className="bg-amber-100 text-amber-800">Needs a new lock</Badge>
                      ) : null}
                      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-muted-foreground">
                No spaces yet. Make one, then choose who can see it.
              </p>
            )}
          </section>
          <MemberAccess />
        </div>
        <aside className="flex-[1_1_300px] lg:max-w-100">
          <MySafetyCode />
        </aside>
      </div>
      <ConfirmPersonDialog
        person={checking}
        onClose={() => setChecking(null)}
        onConfirmed={async () => {
          await refresh();
          toast.success("You can now open the shared passwords");
        }}
      />
    </div>
  );
}

function Pending({ share, onOpen }: { share: PendingShare; onOpen: () => void }) {
  const { userId, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const { sender, spaceId, role } = share;
  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-50 flex-1 break-words">
          <strong>{sender.name}</strong> shared a space with you.
          <span className="block text-[13px] text-muted-foreground">
            {sender.email} · You can {role}
          </span>
        </p>
        <Button className="h-10" onClick={onOpen}>
          Open
        </Button>
        <Button
          variant="outline"
          className="h-10"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await removeMember(spaceId, userId);
              if (!result.ok) return result.error;
              await refresh();
            })
          }
        >
          No thanks
        </Button>
      </div>
      <FormError>{error}</FormError>
    </li>
  );
}
