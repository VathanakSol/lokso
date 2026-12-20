"use client";

import { ScanFace } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getUnlockData } from "@/app/(auth)/actions";
import { FormError, PasswordField, useSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { useOpenVault, useVault } from "@/components/vault-provider";
import { derivePasswordKeys, openAccountKeyForDevice, wrapForDevice } from "@/lib/crypto/keys";
import {
  askDevice,
  canCheckPerson,
  discardPasskey,
  type DeviceUnlock,
  forgetDeviceUnlock,
  forgetOldDeviceUnlock,
  makePasskey,
  saveDeviceUnlock,
  useDeviceUnlock,
  wasRefused,
} from "@/lib/device-unlock";

/** Closes the device's prompt when the screen it belongs to goes away. */
function usePrompt() {
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  return () => {
    request.current?.abort();
    request.current = new AbortController();
    return request.current.signal;
  };
}

/**
 * On the locked screen. It waits for a click: a camera that recognises whoever sits there would
 * otherwise open the vault again the moment it was locked.
 */
export function DeviceUnlockButton({ userId }: { userId: string }) {
  const saved = useDeviceUnlock(userId);
  return saved ? <UnlockButton userId={userId} saved={saved} /> : null;
}

function UnlockButton({ userId, saved }: { userId: string; saved: DeviceUnlock }) {
  const router = useRouter();
  const { unlock } = useVault();
  const { error, pending, run } = useSubmit();
  const prompt = usePrompt();

  async function submit() {
    const signal = prompt();
    try {
      // First, because some browsers only show the prompt right after a click.
      const secret = await askDevice(saved, signal);
      const data = await getUnlockData();
      if (!data) return router.push("/sign-in");
      if (data.userId !== userId) return "Please reload the page and try again.";
      if (forgetOldDeviceUnlock(userId, data.salt)) {
        toast.info("Your master password changed, so face unlock was turned off", {
          description: "Use your master password, then turn it on again under Account.",
        });
        return;
      }
      if (!secret) return "This browser couldn’t use it. Please enter your master password.";
      const accountKey = await openAccountKeyForDevice(secret, saved.wrappedAccountKey, userId);
      if (!signal.aborted) unlock({ userId, accountKey });
    } catch (problem) {
      return wasRefused(problem)
        ? "That didn’t work. Try again, or enter your master password."
        : "We couldn’t open your vault this way. Please enter your master password.";
    }
  }

  return (
    <div className="grid gap-5">
      <Button type="button" size="lg" disabled={pending} onClick={() => run(submit)}>
        <ScanFace aria-hidden />
        {pending ? "Checking it’s you…" : "Unlock with face or fingerprint"}
      </Button>
      <FormError>{error}</FormError>
      <p className="text-center text-sm text-muted-foreground">or use your master password</p>
    </div>
  );
}

/** On the Account page. */
export function DeviceUnlockSetting({ email }: { email: string }) {
  const { userId } = useOpenVault();
  const saved = useDeviceUnlock(userId);
  const [able, setAble] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let current = true;
    void canCheckPerson().then((answer) => current && setAble(answer));
    return () => {
      current = false;
    };
  }, []);

  return (
    <section className="grid grid-cols-1 gap-5 rounded-[20px] border bg-card p-5 sm:p-7">
      <div className="grid gap-1.5">
        <h2 className="text-lg font-bold">Unlock with face or fingerprint</h2>
        <p className="text-muted-foreground">
          Open your locked vault on this device without typing your master password. Your device
          checks your face or fingerprint, and Lokso never sees them. You still need your master
          password to sign in.
        </p>
        <p className="text-muted-foreground">
          Your device also accepts its own PIN or password. Anyone who knows that, or whose face or
          fingerprint is set up here, could open your vault. Don’t turn this on for a shared device.
        </p>
      </div>
      {saved ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-semibold text-green-700">On in this browser</p>
          <Button
            variant="outline"
            onClick={() => {
              forgetDeviceUnlock(userId);
              toast.success("Face unlock turned off", {
                description: "A passkey for Lokso may stay in your device’s settings. It opens nothing now.",
              });
            }}
          >
            Turn off
          </Button>
        </div>
      ) : asking ? (
        <TurnOn email={email} userId={userId} onClose={() => setAsking(false)} />
      ) : able === false ? (
        <p className="text-sm">
          This browser can’t check your face or fingerprint. Set up Windows Hello, Face ID, Touch ID
          or a screen lock on your device first, then reload this page.
        </p>
      ) : (
        <Button
          variant="outline"
          className="justify-self-start"
          disabled={!able}
          onClick={() => setAsking(true)}
        >
          Turn on
        </Button>
      )}
    </section>
  );
}

function TurnOn({
  email,
  userId,
  onClose,
}: {
  email: string;
  userId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { error, pending, run } = useSubmit();
  const prompt = usePrompt();
  const [password, setPassword] = useState("");

  async function turnOn() {
    const signal = prompt();
    const data = await getUnlockData();
    if (!data) return router.push("/sign-in");
    if (data.userId !== userId) return "Please reload the page and try again.";
    const { wrappingKey } = await derivePasswordKeys(password, data.salt, data.params);
    // Opens it once before asking the device, so a wrong password leaves no passkey behind.
    const wrap = (secret: Uint8Array<ArrayBuffer>) =>
      wrapForDevice(wrappingKey, data.wrappedAccountKey, userId, secret);
    try {
      await wrap(new Uint8Array(32));
    } catch {
      return "That master password isn’t right.";
    }
    let passkey;
    try {
      passkey = await makePasskey(email, signal);
    } catch (problem) {
      if (wasRefused(problem)) return "Your device didn’t confirm it was you. Please try again.";
      throw problem;
    }
    if (!passkey) {
      return "This browser or device can’t do this yet. Updating both may help. Your master password still works. If a passkey for Lokso stays in your device’s settings, it opens nothing.";
    }
    const { secret, ...rest } = passkey;
    const wrappedAccountKey = await wrap(secret);
    if (
      signal.aborted ||
      !saveDeviceUnlock(userId, { ...rest, wrappedAccountKey, passwordSalt: data.salt })
    ) {
      discardPasskey(rest.credentialId);
      return "Your browser didn’t allow saving this setting. A passkey for Lokso may stay in your device’s settings. It opens nothing.";
    }
    toast.success("Face unlock is on in this browser");
    onClose();
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(turnOn);
      }}
    >
      <PasswordField
        label="Master password"
        hint="Your device asks for your face, fingerprint or PIN next."
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoFocus
      />
      <FormError>{error}</FormError>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Turning on…" : "Continue"}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
