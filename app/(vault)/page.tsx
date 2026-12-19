import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Home } from "@/components/vault/home";
import { requireUser } from "@/lib/auth/session";

// VaultShell leaves this page out while the vault is locked, so Next.js cannot validate it.
export const instant = false;

export default async function Page() {
  const { name } = await requireUser();
  return (
    <ForgetOnLeave>
      <Home name={name} />
    </ForgetOnLeave>
  );
}
