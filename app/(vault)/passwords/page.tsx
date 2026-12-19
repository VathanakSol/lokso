import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Passwords } from "@/components/vault/passwords";

export const metadata: Metadata = { title: "Passwords · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page({ searchParams }: PageProps<"/passwords">) {
  const { space } = await searchParams;
  const spaceId = typeof space === "string" ? space : "";
  return (
    <ForgetOnLeave>
      <Passwords key={spaceId} firstSpaceId={spaceId} />
    </ForgetOnLeave>
  );
}
