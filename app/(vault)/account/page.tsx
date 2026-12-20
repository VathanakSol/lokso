import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Account } from "@/components/vault/account";
import { requireUser } from "@/lib/auth/session";
import { countBackupCodes } from "@/lib/auth/two-step";
import { emailIsOn } from "@/lib/email";

export const metadata: Metadata = { title: "Account and security · Lokso" };

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page() {
  const user = await requireUser();
  const backupCodesLeft = await countBackupCodes(user.id);
  return (
    <ForgetOnLeave>
      <Account
        email={user.email}
        isAdmin={user.isAdmin}
        backupCodesLeft={backupCodesLeft}
        emailsInvites={emailIsOn()}
      />
    </ForgetOnLeave>
  );
}
