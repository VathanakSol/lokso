import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { ItemDetails } from "@/components/vault/item-details";

// The name is encrypted, so it cannot go in the title.
export const metadata: Metadata = { title: "Password details · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page({ params }: PageProps<"/items/[id]">) {
  const { id } = await params;
  return (
    <ForgetOnLeave>
      <ItemDetails key={id} id={id} />
    </ForgetOnLeave>
  );
}
