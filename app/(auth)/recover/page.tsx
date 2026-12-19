import type { Metadata } from "next";
import { RecoverForm } from "@/components/auth/recover-form";
import { ForgetOnLeave } from "@/components/forget-on-leave";

export const metadata: Metadata = { title: "Recover your account · Lokso" };

export default function Page() {
  return (
    <ForgetOnLeave>
      <RecoverForm />
    </ForgetOnLeave>
  );
}
