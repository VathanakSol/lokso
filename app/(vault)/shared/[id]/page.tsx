import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { SpaceSharing } from "@/components/vault/space-sharing";

// The name is encrypted, so it cannot go in the title.
export const metadata: Metadata = { title: "Who can see this space · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page({ params, searchParams }: PageProps<"/shared/[id]">) {
  const [{ id }, { item }] = await Promise.all([params, searchParams]);
  return (
    <ForgetOnLeave>
      <SpaceSharing key={id} id={id} itemId={typeof item === "string" ? item : null} />
    </ForgetOnLeave>
  );
}
