"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { ArrowRight, KeyRound, LayoutDashboard, Monitor, Settings } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HealthCards, PasswordHealth, type HealthFilter } from "./password-health";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { LOCK_MINUTES, type Preferences, setPreferences, usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { ActivityLog } from "./activity-log";
import { ActiveSessions } from "./active-sessions";
import { LeakCheck, useLeakCheck } from "./leak-check";
import { ItemNames, plural, ScoreRing, useHealth } from "./health-panel";
import { RemovePerson } from "./remove-person";
import { useReminders } from "./expiration";
import { BackupPanel } from "./backup-panel";
import { ChangeLists } from "./change-lists";
import { useBackupsDue } from "./notifications";
import { PhoneResets } from "./phone-resets";
import { SecurityAlerts } from "./security-alerts";

const sections = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "health", label: "Password health", icon: KeyRound },
  { key: "sessions", label: "Sessions", icon: Monitor },
  { key: "settings", label: "Settings", icon: Settings },
];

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
  emailOn,
}: {
  isAdmin: boolean;
  backupCodesLeft: number;
  emailOn: boolean;
}) {
  const { contents } = useOpenVault();
  const search = useSearchParams();
  const tab = sections.find(section => section.key === search.get("tab"))?.key ?? "overview";
  const [filter, setFilter] = useState<HealthFilter>("all");
  function navigate(next: string) {
    const url = new URL(window.location.href);
    url.hash = "";
    if (next === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }
  function review(category: HealthFilter) {
    setFilter(category);
    navigate("health");
    document.getElementById("security-tabs")?.scrollIntoView({ block: "nearest" });
  }

  const health = useHealth(contents.items);
  const leaks = useLeakCheck(contents.items);
  const leaked = leaks.leaked.length;
  const due = useReminders(contents.items);
  const unsaved = useBackupsDue();
  const tasks: Task[] = due.map(({ item, date, days, message }, index) => ({
    key: index === 0 ? "expiration" : "expiration-" + item.id,
    title: item.name,
    detail: [message, date, item.environment, contents.spaces.find(s => s.id === item.spaceId)?.name]
      .filter(Boolean).join(" · "),
    href: `/items/${item.id}`,
    action: "Review",
    color: days <= 0 ? "bg-red-50" : "bg-amber-50",
  }));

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
  if (unsaved.length) {
    tasks.push({
      key: "backup",
      title: `${plural(unsaved.length, "space needs", "spaces need")} a new backup`,
      detail: unsaved.slice(0, 3).map(({ name, message }) => `${name}: ${message.toLowerCase()}`).join(" · ") +
        (unsaved.length > 3 ? ` · and ${unsaved.length - 3} more` : ""),
      action: "See backups",
      href: "/security?tab=settings#backups",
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

  const ready = health !== null;
  // The dashboard link can arrive before the browser finishes checking passwords.
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (target === "backups" && tab !== "settings") {
      window.history.replaceState(null, "", "/security?tab=settings#backups");
      return;
    }
    if (!ready && target !== "backups") return;
    if (["weak", "reused", "old", "expiration", "backups"].includes(target)) {
      document.getElementById(target)?.scrollIntoView({ block: "center" });
    }
  }, [ready, tab]);

  const nothing = !contents.items.length || loaded?.checked === 0;
  return (
    <div className="grid grid-cols-1 gap-6">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">Security Center</h1>
        <p className="mt-1.5 text-muted-foreground">Monitor your password health and account protection.</p>
      </header>
      <SecurityAlerts />
      {isAdmin ? <PhoneResets emailOn={emailOn} /> : null}
      <Tabs value={tab} onValueChange={value => navigate(String(value))} className="min-w-0 gap-5">
        <div className="overflow-x-auto" id="security-tabs">
          <TabsList variant="line" aria-label="Security" className="relative w-max min-w-full justify-start gap-0 border-b group-data-horizontal/tabs:h-12">
            {sections.map(({ key, label, icon: Icon }) => (
              <TabsTrigger key={key} value={key} className="flex-none px-3 font-semibold after:hidden data-active:text-primary sm:px-5">
                <Icon aria-hidden className="max-sm:hidden" /> {label}
              </TabsTrigger>
            ))}
            <BaseTabs.Indicator className="absolute bottom-0 left-0 h-0.5 w-[var(--active-tab-width)] translate-x-[var(--active-tab-left)] rounded-full bg-primary motion-safe:transition-[translate,width] motion-safe:duration-[180ms]" />
          </TabsList>
        </div>
        <TabsContent value="overview" className="grid grid-cols-1 gap-5">
          <section className="flex flex-col items-center gap-4 rounded-[20px] border bg-card p-5 text-center sm:flex-row sm:gap-7 sm:p-6 sm:text-left">
            {nothing ? null : loaded ? (
              <ScoreRing score={loaded.score} large />
            ) : health === "failed" ? null : (
              <Skeleton className="size-30 rounded-full" />
            )}
            <div className="min-w-0 sm:flex-1">
              <p className="mb-1 text-sm font-semibold text-primary">Password security score</p>
              <h2 className="text-2xl leading-tight font-extrabold tracking-tight">
                {nothing
                  ? "Nothing to check yet"
                  : leaked
                    ? "Some passwords were leaked"
                  : !loaded
                    ? "Your security"
                    : loaded.score >= 80
                      ? tasks.length
                        ? "Review your security recommendations"
                        : "All local checks passed"
                      : loaded.score >= 50
                        ? "Your passwords could be safer"
                        : "Your passwords need attention"}
              </h2>
              <p className="mt-1.5 text-muted-foreground">
                {health === "failed"
                  ? "We couldn’t check your passwords. Please reload the page."
                  : nothing
                    ? contents.items.length
                      ? "SSH keys aren’t rated. Add a password and we’ll tell you how safe it is."
                      : "Add a password and we’ll tell you how safe it is."
                    : leaked
                      ? `Change ${plural(leaked, "entry", "entries")} listed under Leaked password check first. The score doesn’t include leaks.`
                    : !loaded
                      ? "Checking your passwords…"
                      : loaded.affected
                        ? `Update ${plural(loaded.affected, "entry", "entries")} with strong, unique passwords to reach 100/100.`
                        : tasks.length
                          ? "Work through the list below, from the top."
                          : "There’s nothing to fix right now."}{" "}
                {leaked ? null : "Passwords are checked on your device."}
              </p>
            </div>
            {leaked ? (
              <a href="#leak-check" className={buttonVariants()}>Review leaks <ArrowRight aria-hidden /></a>
            ) : loaded?.affected ? (
              <Button onClick={() => review(loaded.weak.length ? "weak" : loaded.reused.length ? "reused" : "old")}>
                Improve security <ArrowRight aria-hidden />
              </Button>
            ) : null}
          </section>
          {loaded && <HealthCards health={loaded} review={review} />}
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_35%]">
            <div className="grid grid-cols-1 gap-5">
              {tasks.length ? (
                <section className="rounded-[20px] border bg-card p-5 sm:p-6">
                  <h2 className="mb-3.5 text-[19px] font-bold">Recommended actions</h2>
                  <ul className="grid grid-cols-1 gap-2.5">
                    {tasks.map((task) => (
                      <li
                        key={task.key}
                        id={task.key}
                        className={cn(
                          "grid scroll-mt-24 grid-cols-1 items-center gap-3.5 rounded-2xl p-4 target:ring-2 target:ring-primary sm:grid-cols-[minmax(0,1fr)_10rem]",
                          task.color,
                        )}
                      >
                        <div className="min-w-0 [overflow-wrap:anywhere]">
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
              ) : loaded ? (
                <section className="rounded-[20px] border bg-card p-5 sm:p-6">
                  <h2 className="text-lg font-bold">Recommended actions</h2>
                  <p className="mt-2 text-muted-foreground">{leaked ? "Review the leaked passwords below." : "No outstanding local checks."}</p>
                </section>
              ) : null}
            </div>
            <Protection emailOn={emailOn} manage={() => navigate("settings")} />
          </div>
          <LeakCheck
            {...leaks}
            skipped={contents.unreadable > 0 || contents.pending.length > 0}
          />
        </TabsContent>
        <TabsContent value="health">
          {loaded ? <PasswordHealth health={loaded} filter={filter} onFilter={setFilter} /> : (
            <p role="status">{health === "failed" ? "Couldn’t check passwords. Reload to try again." : "Checking passwords…"}</p>
          )}
        </TabsContent>
        <TabsContent value="sessions" className="grid grid-cols-1 gap-5">
          <ActiveSessions />
          <ActivityLog />
        </TabsContent>
        <TabsContent value="settings" className="grid grid-cols-1 gap-5">
          <SafetySettings emailOn={emailOn} />
          <BackupPanel />
          {isAdmin && <ChangeLists />}
          {isAdmin && <RemovePerson />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Protection({ emailOn, manage }: { emailOn: boolean; manage: () => void }) {
  const { lockMinutes, clearClipboard } = usePreferences();
  const rows = [
    ["Two-step sign-in", "Always on"],
    ["Email alerts", emailOn ? "Always on" : "Not set up"],
    ["Auto-lock", lockMinutes + " min"],
    ["Clear clipboard", clearClipboard ? "30 sec" : "Off"],
  ];
  return (
    <section className="rounded-[20px] border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">Account protection</h2>
      <dl className="mt-2 divide-y">
        {rows.map(([label, value]) => (
          <div className="flex flex-wrap justify-between gap-2 py-3" key={label}>
            <dt>{label}</dt>
            <dd className={cn("font-semibold", value === "Always on" && "text-green-700")}>{value}</dd>
          </div>
        ))}
      </dl>
      <Button variant="link" className="px-0" onClick={manage}>Manage settings <ArrowRight aria-hidden /></Button>
    </section>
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

function SafetySettings({ emailOn }: { emailOn: boolean }) {
  const id = useId();
  const { lockMinutes, clearClipboard } = usePreferences();
  const save = (change: Partial<Preferences>) => {
    if (!setPreferences(change)) toast.error("Your browser didn’t allow saving this setting.");
  };
  return (
    <>
      <section className="rounded-[20px] border bg-card p-5 sm:p-6">
        <h2 className="text-[19px] font-bold">Browser protection</h2>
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
      </section>
      <section className="rounded-[20px] border bg-card p-5 sm:p-6">
        <h2 className="text-[19px] font-bold">Account protection</h2>
        <Setting
          id={`${id}-codes`}
          label="Ask everyone for a phone code"
          help="2-step sign-in for the whole team"
        >
          <span className="shrink-0 text-sm font-semibold text-green-700">Always on</span>
        </Setting>
        <Setting
          id={`${id}-email`}
          label="Email me security alerts"
          help={
            emailOn
              ? "About your own account, such as a sign-in from a new browser"
              : "Whoever runs this server has to set up email first. Until then, look here."
          }
        >
          <span className={cn("shrink-0 text-sm font-semibold", emailOn ? "text-green-700" : "text-amber-800")}>
            {emailOn ? "Always on" : "Not set up"}
          </span>
        </Setting>
      </section>
    </>
  );
}
