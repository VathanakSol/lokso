"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getUnlockData } from "@/app/(auth)/actions";
import { FormError, PasswordField, StepHeading, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useVault } from "@/components/vault-provider";
import { derivePasswordKeys, openAccountKey } from "@/lib/crypto/keys";
import { forgetOldDeviceUnlock, useDeviceUnlock } from "@/lib/device-unlock";
import { DeviceUnlockButton } from "./device-unlock";

export function UnlockForm({ name, userId }: { name: string; userId: string }) {
  const onDevice = useDeviceUnlock(userId) !== null;
  const router = useRouter();
  const { unlock } = useVault();
  const { error, pending, run } = useSubmit();
  const [password, setPassword] = useState("");

  async function submit() {
    const data = await getUnlockData();
    if (!data) {
      router.push("/sign-in");
      return;
    }
    const { wrappingKey } = await derivePasswordKeys(password, data.salt, data.params);
    try {
      const accountKey = await openAccountKey(wrappingKey, data.wrappedAccountKey, data.userId);
      forgetOldDeviceUnlock(data.userId, data.salt);
      unlock({ userId: data.userId, accountKey });
    } catch {
      return "That master password isn’t right.";
    }
  }

  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardContent>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void run(submit);
          }}
        >
          <StepHeading title="Your vault is locked">
            {onDevice ? "Open it to continue" : "Enter your master password to open it"}, {name}.
          </StepHeading>
          <DeviceUnlockButton userId={userId} />
          <PasswordField
            label="Master password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus={!onDevice}
          />
          <FormError>{error}</FormError>
          <Button type="submit" size="lg" variant={onDevice ? "outline" : "default"} disabled={pending}>
            {pending ? "Unlocking…" : "Unlock"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
