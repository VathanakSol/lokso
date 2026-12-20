"use client";

import { useState } from "react";
import { createSpace } from "@/app/(vault)/actions";
import { Field } from "@/components/auth/form-parts";
import { useOpenVault } from "@/components/vault-provider";
import { sealNewSpace, type Space } from "@/lib/crypto/vault";
import { peopleIn } from "./display";

const NEW_SPACE = "new";

type SpaceKey = Pick<Space, "id" | "keyVersion" | "key">;

/** The choice of where to save something: a space the user can add to, or a new one. */
export function useSpaceChoice(exclude?: string) {
  const { userId, accountKey, contents } = useOpenVault();
  const spaces = contents.spaces.filter((space) => space.role !== "view" && space.id !== exclude);
  const [choice, setChoice] = useState(spaces[0]?.id ?? NEW_SPACE);
  const [name, setName] = useState(spaces.length ? "" : "Personal");
  // Kept if the next step fails after the space was made, so a retry reuses it.
  const [made, setMade] = useState<SpaceKey | null>(null);

  /** Returns a message instead if the space could not be made. */
  async function findOrMake(): Promise<SpaceKey | string> {
    const existing = spaces.find((space) => space.id === choice);
    if (existing) return existing;
    // Once loaded, use the current key rather than the one it was made with.
    if (made) return spaces.find((space) => space.id === made.id) ?? made;
    if (!name.trim()) return "Please give the space a name.";
    const { space, upload } = await sealNewSpace(name.trim(), accountKey, userId);
    const result = await createSpace(upload);
    if (!result.ok) return result.error;
    setMade(space);
    return space;
  }
  return {
    spaces,
    choice,
    setChoice,
    name,
    setName,
    made,
    findOrMake,
    /** Null until a new space has been made. */
    spaceId: choice === NEW_SPACE ? (made?.id ?? null) : choice,
  };
}

export function SpaceChoice({
  state,
  legend,
}: {
  state: ReturnType<typeof useSpaceChoice>;
  legend: React.ReactNode;
}) {
  const { spaces, choice, setChoice, name, setName, made } = state;
  // A space made by a failed first try is the "new space" here, not a second entry.
  const listed = spaces.filter((space) => space.id !== made?.id);
  return (
    <>
      <fieldset className="grid gap-3">
        <legend className="mb-3 text-[15px]">{legend}</legend>
        {[...listed, null].map((space) => {
          const id = space?.id ?? NEW_SPACE;
          return (
            <label
              key={id}
              className="flex cursor-pointer items-center gap-3 rounded-[14px] border-[1.5px] border-input p-4 has-checked:border-primary has-checked:bg-[#faf8ff]"
            >
              <input
                type="radio"
                name="space"
                checked={choice === id}
                onChange={() => setChoice(id)}
                className="size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <strong className="block truncate text-[15px]">
                  {space?.name ?? "A new space"}
                </strong>
                <span className="text-[13px] text-muted-foreground">
                  {space ? peopleIn(space) : "Only you, to begin with"}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {choice === NEW_SPACE ? (
        <Field
          label="Name of the new space"
          autoComplete="off"
          maxLength={60}
          disabled={made !== null}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      ) : null}
    </>
  );
}
