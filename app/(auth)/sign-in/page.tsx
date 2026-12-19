import type { Metadata } from "next";
import { SignInForm } from "@/components/auth/sign-in-form";
import { ForgetOnLeave } from "@/components/forget-on-leave";

export const metadata: Metadata = { title: "Sign in · Lokso" };

export default function Page() {
  return (
    <ForgetOnLeave>
      <SignInForm />
    </ForgetOnLeave>
  );
}
