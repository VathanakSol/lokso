import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Welcome } from "@/components/vault/welcome";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Welcome · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page() {
  const { name, isAdmin } = await requireUser();
  return (
    <ForgetOnLeave>
      <Welcome name={name} isAdmin={isAdmin} />
    </ForgetOnLeave>
  );
}
