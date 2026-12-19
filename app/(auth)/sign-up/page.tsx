import type { Metadata } from "next";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { ForgetOnLeave } from "@/components/forget-on-leave";

export const metadata: Metadata = { title: "Create an account · Lokso" };

export default function Page() {
  return (
    <ForgetOnLeave>
      <SignUpForm />
    </ForgetOnLeave>
  );
}
