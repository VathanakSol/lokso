import { Suspense } from "react";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { VaultShell } from "@/components/vault/shell";
import { VaultSplash } from "@/components/vault/vault-splash";
import { requireUser } from "@/lib/auth/session";

export default function VaultLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<VaultSplash />}>
      <SignedIn>{children}</SignedIn>
    </Suspense>
  );
}

async function SignedIn({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <ForgetOnLeave>
      <VaultShell user={user}>{children}</VaultShell>
    </ForgetOnLeave>
  );
}
