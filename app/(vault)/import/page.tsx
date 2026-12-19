import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { ImportPasswords } from "@/components/vault/import-passwords";

export const metadata: Metadata = { title: "Import from a file · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default function Page() {
  return (
    <ForgetOnLeave>
      <ImportPasswords />
    </ForgetOnLeave>
  );
}
