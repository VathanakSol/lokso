"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  type Departure,
  loadDeparture,
  loadTeam,
  removePerson,
  restorePerson,
  type TeamPerson,
} from "@/app/(vault)/security/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { useOpenVault } from "@/components/vault-provider";
import { ConfirmIdentity } from "./account";
import { plural } from "./health-panel";

/** For admins: turns off the account of someone who left. */
export function RemovePerson() {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-2xl border-[1.5px] border-red-200 p-4">
      <h2 className="text-[15px] font-bold">Someone left the team?</h2>
      <p className="mt-1 mb-3 text-sm leading-normal text-muted-foreground">
        Remove them in one step. We’ll list the passwords they used so you can change them.
      </p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger
          render={<Button variant="outline" className="h-10 border-red-200 text-red-700" />}
        >
          Remove a person
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          {open ? <Steps onClose={() => setOpen(false)} /> : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Steps({ onClose }: { onClose: () => void }) {
  const id = useId();
  const { userId, refresh } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const [confirming, setConfirming] = useState(false);
  const [team, setTeam] = useState<TeamPerson[] | "failed" | null>(null);
  const [chosen, setChosen] = useState("");
  const [check, setCheck] = useState<{ person: TeamPerson; departure: Departure } | null>(null);
  const [done, setDone] = useState(false);
  const [restoring, setRestoring] = useState<TeamPerson | null>(null);

  useEffect(() => {
    loadTeam().then(
      (people) => setTeam(people ?? "failed"),
      () => setTeam("failed"),
    );
  }, []);

  if (check && done) {
    const { person, departure } = check;
    return (
      <>
        <DialogHeader>
          <DialogTitle className="break-words">{person.name} is removed</DialogTitle>
          <DialogDescription>
            They can’t sign in or open anything from now on. They may have kept passwords, so change
            these on the site or system itself.
          </DialogDescription>
        </DialogHeader>
        <UsedPasswords departure={departure} />
        {departure.used.length ? (
          <p className="text-sm">
            We keep this list on the Security screen, under “Change after someone left”, so you can tick
            each one off.
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          Spaces they were in need a new lock. Each space’s manager will see a reminder here.
        </p>
        <Button onClick={onClose}>Done</Button>
      </>
    );
  }
  if (check && confirming) {
    const { person, departure } = check;
    return (
      <>
        <DialogTitle className="sr-only">Confirm removing {person.name}</DialogTitle>
        <ConfirmIdentity
          onConfirm={async (authKey, code) => {
            const { version } = departure;
            const result = await removePerson({ userId: person.id, version, authKey, code });
            if (!result.ok) return result.error;
            setDone(true);
            await refresh();
          }}
        />
        <Button
          variant="outline"
          onClick={() => {
            setConfirming(false);
            setCheck(null);
          }}
        >
          Go back
        </Button>
      </>
    );
  }
  if (check) {
    const { person, departure } = check;
    return (
      <>
        <DialogHeader>
          <DialogTitle className="break-words">Remove {person.name}?</DialogTitle>
          <DialogDescription className="break-words">
            {person.name} ({person.email}) can’t sign in or open anything any more. Screens they
            have open lock within about a minute. Their private links stop working.
          </DialogDescription>
        </DialogHeader>
        {departure.heirs.length ? (
          <p className="rounded-[14px] bg-amber-50 p-3.5 text-sm">
            Some spaces have no other manager.{" "}
            {departure.heirs.map((heir) => (
              <span key={heir.id}>
                <strong>{heir.id === userId ? "You" : heir.name}</strong> will manage{" "}
                {plural(heir.spaces, "space", "spaces")}.{" "}
              </span>
            ))}
          </p>
        ) : null}
        {departure.stuck ? (
          <p className="rounded-[14px] bg-amber-50 p-3.5 text-sm">
            {plural(departure.stuck, "space has", "spaces have")} only people with an end date left,
            so nobody can take over. They can use the passwords until then. If {person.name} comes
            back, they will manage {departure.stuck === 1 ? "it" : "them"} again.
          </p>
        ) : null}
        <UsedPasswords departure={departure} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setCheck(null)}>
            Back
          </Button>
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            Remove from the team
          </Button>
        </DialogFooter>
      </>
    );
  }

  const people = team && team !== "failed" ? team : [];
  if (restoring) {
    return (
      <>
        <DialogTitle className="break-words">Let {restoring.name} back in</DialogTitle>
        <ConfirmIdentity
          onConfirm={async (authKey, code) => {
            const result = await restorePerson(restoring.id, authKey, code);
            if (!result.ok) return result.error;
            setTeam(
              people.map((each) => (each.id === restoring.id ? { ...each, removed: false } : each)),
            );
            setRestoring(null);
            toast.success("Team member can sign in again", {
              description: "Add them to the spaces they need.",
            });
          }}
        />
        <Button variant="outline" onClick={() => setRestoring(null)}>
          Go back
        </Button>
      </>
    );
  }
  const current = people.filter((person) => !person.removed);
  const removed = people.filter((person) => person.removed);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Who left?</DialogTitle>
        <DialogDescription>You’ll see what they used before anything happens.</DialogDescription>
      </DialogHeader>
      {team === "failed" ? (
        <p role="alert">We couldn’t load your team. Please close this and try again.</p>
      ) : !team ? (
        <p role="status" className="text-muted-foreground">
          Loading…
        </p>
      ) : (
        <>
          {current.length ? (
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  const person = current.find((each) => each.id === chosen);
                  if (!person) return "Please choose a person.";
                  const departure = await loadDeparture(person.id);
                  if (!departure) return "We couldn’t load what they used. Please try again.";
                  setCheck({ person, departure });
                });
              }}
            >
              <div className="grid gap-2">
                <label htmlFor={id} className="text-sm font-semibold">
                  Person
                </label>
                <Select
                  id={id}
                  required
                  value={chosen}
                  onChange={setChosen}
                  className="h-12 w-full px-3.5 text-[15px] font-normal"
                  options={[
                    ["", "Choose…"],
                    ...current.map((person) => [person.id, `${person.name} (${person.email})`] as const),
                  ]}
                />
              </div>
              <FormError>{error}</FormError>
              <Button type="submit" disabled={pending}>
                {pending ? "Checking…" : "Continue"}
              </Button>
            </form>
          ) : (
            <p className="text-muted-foreground">There’s nobody else on your team to remove.</p>
          )}
          {removed.length ? (
            <div className="border-t pt-4">
              <h3 className="text-[15px] font-bold">Removed</h3>
              <ul className="mt-2 grid gap-2">
                {removed.map((person) => (
                  <Removed
                    key={person.id}
                    person={person}
                    onRestore={() => setRestoring(person)}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

function UsedPasswords({ departure }: { departure: Departure }) {
  const { contents } = useOpenVault();
  const used = departure.used.flatMap(({ itemId }) => {
    const item = contents.items.find((each) => each.id === itemId);
    return item ? [item] : [];
  });
  const elsewhere = departure.usedElsewhere + departure.used.length - used.length;
  return (
    <div data-testid="used" className="text-sm">
      {used.length ? (
        <>
          <p className="font-semibold">Passwords they used or changed</p>
          <ul className="mt-1.5 grid gap-1">
            {used.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/items/${item.id}`}
                  className="font-semibold text-primary break-words hover:underline"
                >
                  {item.name}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>We have no record of them using a password you can see.</p>
      )}
      {elsewhere ? (
        <p className="mt-1.5 text-muted-foreground">
          {elsewhere === 1 ? "One more is" : `${elsewhere} more are`} in spaces you can’t open. Ask
          the people who manage those.
        </p>
      ) : null}
      {departure.usedDeleted ? (
        <p className="mt-1.5 text-muted-foreground">
          {departure.usedDeleted === 1
            ? "One more was deleted from Lokso, so we can’t name it. It"
            : `${departure.usedDeleted} more were deleted from Lokso, so we can’t name them. They`}{" "}
          may still work on the site or system itself.
        </p>
      ) : null}
      <p className="mt-1.5 text-muted-foreground">
        They could also see everything else in the spaces they belonged to.
      </p>
    </div>
  );
}

function Removed({ person, onRestore }: { person: TeamPerson; onRestore: () => void }) {
  return (
    <li>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">
          {person.name} <span className="text-muted-foreground">({person.email})</span>
        </span>
        <Button variant="outline" size="sm" onClick={onRestore}>
          Let back in<span className="sr-only"> {person.name}</span>
        </Button>
      </div>
    </li>
  );
}
