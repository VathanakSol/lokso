import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { SharedSpaces } from "@/components/vault/shared-spaces";

export const metadata: Metadata = { title: "Shared · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default function Page() {
  return (
    <ForgetOnLeave>
      <SharedSpaces />
    </ForgetOnLeave>
  );
}
