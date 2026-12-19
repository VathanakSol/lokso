import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { AddPassword } from "@/components/vault/add-password";

export const metadata: Metadata = { title: "Add a password · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default function Page() {
  return (
    <ForgetOnLeave>
      <AddPassword />
    </ForgetOnLeave>
  );
}
