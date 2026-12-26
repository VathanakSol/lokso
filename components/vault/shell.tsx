"use client";

import { motion, MotionConfig } from "motion/react";
import { useEffect, useRef } from "react";
import { CircleQuestionMark, House, KeyRound, Users, Lock, LogOut, Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "@/app/(auth)/actions";
import { Logo } from "@/components/logo";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useVault } from "@/components/vault-provider";
import { AlertsProvider, useAlerts } from "./security-alerts";
import { LibraryProvider } from "./library";
import { InboxProvider, Notifications } from "./notifications";
import { QuickSearch } from "./quick-search";
import { UnlockForm } from "./unlock-form";
import { VaultSplash } from "./vault-splash";

const NAV = [
  { href: "/", label: "Home", icon: House },
  { href: "/passwords", label: "Passwords", icon: KeyRound },
  { href: "/shared", label: "Shared", icon: Users },
  { href: "/security", label: "Security", icon: ShieldCheck },
];

type User = { id: string; name: string; email: string };

function Count({ value, label }: { value: number; label: string }) {
  return value ? (
    <span className="max-sm:absolute max-sm:right-0 max-sm:top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">
      {value}
      <span className="sr-only"> {label}</span>
    </span>
  ) : null;
}

function AlertCount() {
  return <Count value={useAlerts().alerts.length} label="to check" />;
}

/** The header, and a gate: screens below it only render while the vault is open. */
export function VaultShell({ user, children }: { user: User; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { vault, contents, loadFailed, lock, refresh } = useVault();
  const unlocked = vault?.userId === user.id;

  const main = useRef<HTMLElement>(null);
  const ready = unlocked && !!contents;
  useEffect(() => {
    if (!ready || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const entrance = main.current?.animate(
      [{ opacity: 0.65, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
      { duration: 240, easing: "cubic-bezier(.22,1,.36,1)" },
    );
    return () => entrance?.cancel();
  }, [pathname, ready]);

  if (unlocked && !contents && !loadFailed) return <VaultSplash onLock={lock} />;

  async function leave() {
    lock();
    await signOut();
    router.push("/sign-in");
  }

  return (
    <AlertsProvider key={user.id} userId={user.id} open={unlocked && contents !== null}>
      <MotionConfig reducedMotion="user">
      <InboxProvider key={String(unlocked && !!contents)} active={unlocked && !!contents}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-8">
        <Link href="/" aria-label="Lokso home">
          <Logo />
        </Link>
        {unlocked ? (
          <nav
            aria-label="Main"
            className="flex flex-wrap gap-1 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-30 max-sm:grid max-sm:grid-cols-4 max-sm:border-t max-sm:bg-card max-sm:px-1 max-sm:pt-2 max-sm:pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:mr-auto sm:ml-4"
          >
            {NAV.map(({ href, label, icon: Icon }) => {
              const here =
                href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(href) ||
                    (href === "/passwords" && pathname.startsWith("/items/"));
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={here ? "page" : undefined}
                  className="relative isolate inline-flex h-10 items-center gap-2 rounded-full px-4 text-[15px] max-sm:h-13 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:rounded-xl max-sm:px-0 max-sm:text-xs font-semibold text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:hover:bg-transparent aria-[current=page]:text-secondary-foreground"
                >
                  {here && (
                    <motion.span aria-hidden layoutId="vault-nav" className="absolute inset-0 -z-10 rounded-full bg-secondary max-sm:rounded-xl"
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }} />
                  )}
                  <Icon aria-hidden className="size-5 sm:hidden" />
                  {label}
                  {href === "/shared" ? (
                    <Count value={contents?.pending.length ?? 0} label="waiting" />
                  ) : null}
                  {href === "/security" ? <AlertCount /> : null}
                </Link>
              );
            })}
          </nav>
        ) : null}
        <div className="flex items-center gap-2 sm:gap-3">
          {unlocked ? (
            <>
              {contents && <><QuickSearch /><Notifications /></>}
              {pathname === "/" || pathname === "/add" ? null : (
                <Link href="/add" className={buttonVariants({ className: "h-10 max-sm:px-3" })}>
                  <Plus aria-hidden />
                  <span className="max-sm:sr-only">Add password</span>
                </Link>
              )}
              <Button variant="outline" size="icon" aria-label="Lock" title="Lock" onClick={lock}>
                <Lock aria-hidden />
              </Button>
            </>
          ) : null}
          <Link
            href="/help"
            aria-label="Help"
            title="Help"
            className={buttonVariants({ variant: "outline", size: "icon", className: "max-sm:hidden" })}
          >
            <CircleQuestionMark aria-hidden />
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Your account"
              className="flex size-10 items-center justify-center rounded-full bg-amber-200 text-sm font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {[...user.name][0].toUpperCase()}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <p className="px-2 py-1.5 text-sm">
                <span className="block truncate font-semibold">{user.name}</span>
                <span className="block truncate text-muted-foreground">{user.email}</span>
              </p>
              <DropdownMenuItem render={<Link href="/account" />}>
                <ShieldCheck aria-hidden /> Account and security
              </DropdownMenuItem>
              <DropdownMenuItem className="sm:hidden" render={<Link href="/help" />}>
                <CircleQuestionMark aria-hidden /> Help
              </DropdownMenuItem>
              <DropdownMenuItem onClick={leave}>
                <LogOut aria-hidden /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main ref={main} className="mx-auto w-full max-w-[1200px] px-4 py-9 max-sm:pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-8">
        {!unlocked ? (
          <UnlockForm name={user.name} userId={user.id} />
        ) : contents ? (
          <LibraryProvider>{children}</LibraryProvider>
        ) : (
          <div className="grid justify-items-start gap-4">
            <p role="alert">We couldn’t load your passwords. Check your connection.</p>
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          </div>
        )}
      </main>
      </InboxProvider>
      </MotionConfig>
    </AlertsProvider>
  );
}
