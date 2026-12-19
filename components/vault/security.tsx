"use client";

import Link from "next/link";
import { useEffect, useId } from "react";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { LOCK_MINUTES, type Preferences, setPreferences, usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { ActivityLog } from "./activity-log";
import { ActiveSessions } from "./active-sessions";
import { ItemNames, plural, ScoreRing, useHealth } from "./health-panel";
import { RemovePerson } from "./remove-person";
import { SecurityAlerts } from "./security-alerts";

type Task = {
  key: string;
  title: string;
  detail: React.ReactNode;
  action: string;
  href: string;
  color: string;
};

export function Security({
  isAdmin,
  backupCodesLeft,
}: {
  isAdmin: boolean;
  backupCodesLeft: number;
}) {
  const { contents } = useOpenVault();
  const health = useHealth(contents.items);
  const tasks: Task[] = [];

  for (const space of contents.spaces) {
    if (!space.needsNewKey || space.role !== "manage") continue;
    tasks.push({
      key: space.id,
      title: `${space.name} needs a new lock`,
      detail: "Someone who left could have kept the old key",
      action: "Change the lock",
      href: `/shared/${space.id}`,
      color: "bg-red-50",
    });
  }
  if (backupCodesLeft <= 2) {
    tasks.push({
      key: "codes",
      title: backupCodesLeft
        ? `You only have ${plural(backupCodesLeft, "backup code", "backup codes")} left`
        : "You have no backup codes left",
      detail: "Without them, losing your phone locks you out",
      action: "Make new codes",
      href: "/account",
      color: "bg-amber-50",
    });
  }
  const loaded = health && health !== "failed" ? health : null;
  if (loaded) {
    const { weak, reused, old } = loaded;
    if (weak.length) {
      tasks.push({
        key: "weak",
        title: plural(weak.length, "password is easy to guess", "passwords are easy to guess"),
        detail: <ItemNames items={weak} />,
        action: "Make stronger",
        href: `/items/${weak[0].id}`,
        color: "bg-red-50",
      });
    }
    if (reused.length) {
      tasks.push({
        key: "reused",
        title: plural(reused.length, "entry shares a password", "entries share a password"),
        detail: <ItemNames items={reused} />,
        action: "Change one",
        href: `/items/${reused[0].id}`,
        color: "bg-amber-50",
      });
    }
    if (old.length) {
      tasks.push({
        key: "old",
        title: plural(
          old.length,
          "password is older than 90 days",
          "passwords are older than 90 days",
        ),
        detail: <ItemNames items={old} />,
        action: "Review",
        href: `/items/${old[0].id}`,
        color: "bg-muted",
      });
    }
  }

  const ready = Boolean(loaded);
  // The dashboard link can arrive before the browser finishes checking passwords.
  useEffect(() => {
    if (!ready) return;
    const target = window.location.hash.slice(1);
    if (["weak", "reused", "old"].includes(target)) {
      document.getElementById(target)?.scrollIntoView({ block: "center" });
    }
  }, [ready]);

  return (
    <div className="grid grid-cols-1 gap-6">
      <SecurityAlerts />
      <section className="flex flex-col items-center gap-4 rounded-[20px] border bg-card p-5 text-center sm:flex-row sm:gap-7 sm:p-6 sm:text-left">
        {loaded ? (
          <ScoreRing score={loaded.score} large />
        ) : health === "failed" ? null : (
          <Skeleton className="size-30 rounded-full" />
        )}
        <div className="min-w-0 sm:flex-1">
          <h1 className="text-[28px] leading-tight font-extrabold tracking-tight">
            {!contents.items.length
              ? "Nothing to check yet"
              : !loaded
                ? "Your security"
                : loaded.score >= 80
                  ? tasks.length
                    ? "Your passwords are mostly safe"
                    : "Your passwords are safe"
                  : loaded.score >= 50
                    ? "Your passwords could be safer"
                    : "Your passwords need attention"}
          </h1>
          <p className="mt-1.5 text-muted-foreground">
            {health === "failed"
              ? "We couldn’t check your passwords. Please reload the page."
              : !contents.items.length
                ? "Add a password and we’ll tell you how safe it is."
                : !loaded
                  ? "Checking your passwords…"
                  : loaded.affected
                    ? `Update ${plural(loaded.affected, "entry", "entries")} with strong, unique passwords to reach 100/100.`
                    : tasks.length
                      ? "Work through the list below, from the top."
                      : "There’s nothing to fix right now."}{" "}
            Passwords are checked on your device.
          </p>
        </div>
      </section>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_35%]">
        <div className="contents lg:grid lg:grid-cols-1 lg:gap-6">
          {tasks.length ? (
            <section className="rounded-[20px] border bg-card p-5 sm:p-6">
              <h2 className="mb-3.5 text-[19px] font-bold">To do</h2>
              <ul className="grid gap-2.5">
                {tasks.map((task) => (
                  <li
                    key={task.key}
                    id={task.key}
                    className={cn(
                      "grid scroll-mt-24 grid-cols-1 items-center gap-3.5 rounded-2xl p-4 target:ring-2 target:ring-primary sm:grid-cols-[minmax(0,1fr)_10rem]",
                      task.color,
                    )}
                  >
                    <div className="min-w-0 break-words">
                      <strong className="text-[15px]">{task.title}</strong>
                      <p className="mt-0.5 text-sm text-muted-foreground">{task.detail}</p>
                    </div>
                    <Link
                      href={task.href}
                      className={buttonVariants({ variant: "outline", className: "h-10" })}
                    >
                      {task.action}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="order-2 lg:order-none">
            <ActivityLog />
          </div>
        </div>
        <aside className="contents lg:grid lg:grid-cols-1 lg:gap-6">
          <SafetySettings />
          <ActiveSessions />
          {isAdmin ? (
            <div className="order-3 lg:order-none">
              <RemovePerson />
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Setting({
  id,
  label,
  help,
  children,
}: {
  id: string;
  label: string;
  help: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3.5 border-b py-3.5 last:border-b-0">
      <div className="min-w-0 flex-[1_1_10rem]">
        <p id={id} className="text-[15px] font-semibold">
          {label}
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{help}</p>
      </div>
      {children}
    </div>
  );
}

function SafetySettings() {
  const id = useId();
  const { lockMinutes, clearClipboard } = usePreferences();
  const save = (change: Partial<Preferences>) => {
    if (!setPreferences(change)) toast.error("Your browser didn’t allow saving this setting.");
  };
  return (
    <section className="rounded-[20px] border bg-card p-5 sm:p-6">
      <h2 className="text-[19px] font-bold">Safety settings</h2>
      <Setting
        id={`${id}-lock`}
        label="Lock when I step away"
        help="After this long without use, in this browser"
      >
        <Select
          aria-labelledby={`${id}-lock`}
          value={lockMinutes}
          onChange={(minutes) => save({ lockMinutes: minutes })}
          className="h-10 shrink-0"
          options={LOCK_MINUTES.map((minutes) => [
            minutes,
            minutes === 60 ? "1 hour" : `${minutes} minutes`,
          ])}
        />
      </Setting>
      <Setting
        id={`${id}-clear`}
        label="Clear copied passwords"
        help="After 30 seconds, in this browser, if the page is still open"
      >
        <Switch
          aria-labelledby={`${id}-clear`}
          checked={clearClipboard}
          onCheckedChange={(checked) => save({ clearClipboard: checked })}
        />
      </Setting>
      <Setting
        id={`${id}-codes`}
        label="Ask everyone for a phone code"
        help="2-step sign-in for the whole team"
      >
        <span className="shrink-0 text-sm font-semibold text-green-700">Always on</span>
      </Setting>
    </section>
  );
}
