"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { type ChangeList, checkChange, loadChangeLists } from "@/app/(vault)/security/actions";
import { FormError, useSubmit } from "@/components/auth/form-parts";
import { useOpenVault } from "@/components/vault-provider";
import type { Item } from "@/lib/crypto/vault";
import { isDone } from "@/lib/versions";
import { plural } from "./health-panel";

/**
 * For admins: what removed people knew. A password changed in Lokso since then is ticked by itself,
 * which an admin can undo. Only the browser can see that, so the server keeps just what was ticked
 * or unticked by hand.
 */
export function ChangeLists() {
  const { contents } = useOpenVault();
  const [lists, setLists] = useState<ChangeList[] | "failed" | null>(null);
  const load = useCallback(
    () => loadChangeLists().then((loaded) => setLists(loaded ?? "failed"), () => setLists("failed")),
    [],
  );
  // Also after someone is removed or a password is changed: both load the vault again.
  useEffect(() => {
    void load();
  }, [load, contents]);

  if (lists === "failed") {
    return (
      <p role="alert" className="rounded-[20px] border bg-card p-5 text-sm">
        We couldn’t load the passwords to change after someone left. Please reload the page.
      </p>
    );
  }
  const all = new Map([...contents.items, ...contents.trash].map((item) => [item.id, item]));
  const shown = (lists ?? []).flatMap((list) => {
    const items = list.used.flatMap(({ itemId }) => all.get(itemId) ?? []);
    return items.length || list.used.length || list.usedElsewhere || list.usedDeleted || list.madeBackup
      ? [{ list, items }]
      : [];
  });
  if (!shown.length) return null;
  return (
    <section className="grid grid-cols-1 gap-4 rounded-[20px] border bg-card p-5 sm:p-6">
      <div>
        <h2 className="text-[19px] font-bold">Change after someone left</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          They may have kept these. Change each one on the site or system, then here. Most get ticked
          when you save the new one. Tick the others yourself. This lists what they used: they could
          also see everything else in the spaces they belonged to.
        </p>
      </div>
      {shown.map(({ list, items }) => (
        <PersonList key={list.id} list={list} items={items} reload={load} />
      ))}
    </section>
  );
}

function PersonList({
  list,
  items,
  reload,
}: {
  list: ChangeList;
  items: Item[];
  reload: () => Promise<void>;
}) {
  const { contents } = useOpenVault();
  const { error, pending, run } = useSubmit();
  const trash = new Set(contents.trash.map((item) => item.id));
  const rows = items.map((item) => {
    const tick = list.ticks.find((each) => each.itemId === item.id);
    const done = isDone(item, list.removedAt, tick);
    const extras = Boolean(item.totpKey || item.customFields?.length);
    return { item, done, byHand: tick?.done, extras };
  });
  const left = rows.filter((row) => !row.done).length;
  const elsewhere = list.usedElsewhere + list.used.length - items.length;
  const unseen = elsewhere > 0 || list.usedDeleted > 0 || list.madeBackup;
  const [startOpen] = useState(left > 0);

  return (
    <details open={startOpen} className="min-w-0 border-t pt-3.5">
      <summary className="cursor-pointer text-[15px] font-semibold break-words">
        {list.name}{" "}
        <span className="text-sm font-normal text-muted-foreground">
          · left {new Date(list.removedAt).toLocaleDateString(undefined, { dateStyle: "medium" })} ·{" "}
          {left
            ? `${rows.length - left} of ${rows.length} done`
            : unseen
              ? "check the rest"
              : "all done"}
        </span>
      </summary>
      <ul className="mt-3 grid gap-1">
        {rows
          .toSorted((a, b) => Number(a.done) - Number(b.done))
          .map(({ item, done, byHand, extras }) => (
            <li key={item.id} className="flex min-w-0 items-center gap-3 rounded-[14px] px-2 py-1.5 text-sm">
              <label className="flex size-8 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={done}
                  disabled={pending}
                  onChange={() =>
                    run(async () => {
                      const result = await checkChange(list.id, item.id, !done);
                      await reload();
                      return result.ok ? undefined : result.error;
                    })
                  }
                />
                <span className="sr-only">
                  {item.name} is done, for {list.name}
                </span>
              </label>
              <span className="min-w-0 flex-1 break-words">
                {trash.has(item.id) ? (
                  <span className="font-semibold">{item.name}</span>
                ) : (
                  <Link
                    href={`/items/${item.id}`}
                    className="font-semibold text-primary hover:underline"
                  >
                    {item.name}
                  </Link>
                )}
                <span className="block text-[13px] text-muted-foreground">
                  {[
                    !done ? "Not done yet" : byHand ? "Ticked by an admin" : "Changed since they left",
                    !done && extras && "also change its custom fields or login code, then tick it",
                    trash.has(item.id) && "in Trash",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </li>
          ))}
      </ul>
      <FormError>{error}</FormError>
      {elsewhere || list.usedDeleted ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          Not listed:{" "}
          {[
            elsewhere && `${plural(elsewhere, "password", "passwords")} you can’t open`,
            list.usedDeleted &&
              `${plural(list.usedDeleted, "password", "passwords")} deleted from Lokso`,
          ]
            .filter(Boolean)
            .join(" and ")}
          .
        </p>
      ) : null}
      {list.madeBackup ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          They also asked for a backup of a whole space. Change everything that was in it. The activity
          log below shows which one, if you can open it.
        </p>
      ) : null}
    </details>
  );
}
