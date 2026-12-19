import { Check } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";

const POINTS = [
  "Find any login in seconds and copy it with one click.",
  "Share with teammates without sending passwords in chat.",
  "Locked on your device. Only your team can open it.",
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-card lg:flex-row">
      <section className="flex flex-col justify-between gap-10 bg-primary p-6 text-primary-foreground lg:w-1/2 lg:p-14">
        <Logo onPrimary />
        <div className="hidden max-w-115 gap-7 lg:grid">
          <h1 className="text-[44px] leading-[1.1] font-extrabold tracking-tight">
            All your team’s passwords, in one safe place.
          </h1>
          <ul className="grid gap-4">
            {POINTS.map((point) => (
              <li key={point} className="flex gap-3 leading-normal">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/20">
                  <Check className="size-4" strokeWidth={2.6} aria-hidden />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-primary-foreground/90">
          Need help? Ask your IT admin or{" "}
          <Link href="/help" className="font-semibold text-primary-foreground underline">
            read the quick guide
          </Link>
          .
        </p>
      </section>
      <main className="flex flex-1 items-start justify-center p-6 py-10 lg:items-center lg:p-14">
        <div className="w-full max-w-105">{children}</div>
      </main>
    </div>
  );
}
