import type { Metadata } from "next";
import { ForgetOnLeave } from "@/components/forget-on-leave";
import { Logo } from "@/components/logo";
import { OpenLink } from "@/components/open-link";

export const metadata: Metadata = {
  title: "A password for you · Lokso",
  robots: { index: false },
};

// Public: the key is in the part of the address after #, which the server never gets.
export default function Page() {
  return (
    <main className="mx-auto grid w-full max-w-140 gap-6 px-4 py-10 sm:py-16">
      <Logo />
      <ForgetOnLeave>
        <OpenLink />
      </ForgetOnLeave>
    </main>
  );
}
