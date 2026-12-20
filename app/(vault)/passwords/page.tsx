import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Passwords } from "@/components/vault/passwords";

export const metadata: Metadata = { title: "Passwords · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page({ searchParams }: PageProps<"/passwords">) {
  const { space, favorites } = await searchParams;
  const spaceId = typeof space === "string" ? space : "";
  return (
    <ForgetOnLeave>
      <Passwords key={spaceId + ":" + (favorites === "1")} firstSpaceId={spaceId} favoritesOnly={favorites === "1"} />
    </ForgetOnLeave>
  );
}
