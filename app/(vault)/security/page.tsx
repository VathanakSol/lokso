import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Security } from "@/components/vault/security";
import { requireUser } from "@/lib/auth/session";
import { countBackupCodes } from "@/lib/auth/two-step";
import { emailSettings } from "@/lib/email";

export const metadata: Metadata = { title: "Security · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page() {
  const user = await requireUser();
  const backupCodesLeft = await countBackupCodes(user.id);
  return (
    <ForgetOnLeave>
      <Security isAdmin={user.isAdmin} backupCodesLeft={backupCodesLeft} emailOn={emailSettings() !== null} />
    </ForgetOnLeave>
  );
}
