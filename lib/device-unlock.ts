// Opening the vault with the device's own screen lock: a face, a fingerprint or its PIN. It only
// replaces the master password for unlocking. Signing in still needs the password and a code.
//
// The device keeps a passkey that gives out the same secret each time, after checking the person.
// That secret encrypts a copy of the account key, kept in this browser only. Our server takes no
// part in it and never learns that it is on.
import { useSyncExternalStore } from "react";
import { fromBase64Url, randomBytes, toBase64Url } from "./crypto/keys.ts";

export type DeviceUnlock = {
  credentialId: string;
  /** What the passkey makes the secret from. Not secret itself. */
  salt: string;
  wrappedAccountKey: string;
  /** Of the master password it was turned on with. A new password turns this off. */
  passwordSalt: string;
};

const keyFor = (userId: string) => `secret-key-device-unlock:${userId}`;
const CHANGED = "secret-key-device-unlock-changed";

const read = (userId: string) => {
  try {
    return localStorage.getItem(keyFor(userId));
  } catch {
    return null; // Storage is blocked: the master password still works.
  }
};

export function parseDeviceUnlock(text: string | null): DeviceUnlock | null {
  try {
    const saved = JSON.parse(text ?? "null") as DeviceUnlock | null;
    if (!saved) return null;
    const { credentialId, salt, wrappedAccountKey, passwordSalt } = saved;
    const all = { credentialId, salt, wrappedAccountKey, passwordSalt };
    return Object.values(all).every((value) => typeof value === "string" && value) ? all : null;
  } catch {
    return null;
  }
}

/** False if this browser does not allow saving. */
export function saveDeviceUnlock(userId: string, value: DeviceUnlock) {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(value));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

export function forgetDeviceUnlock(userId: string) {
  const saved = parseDeviceUnlock(read(userId));
  try {
    localStorage.removeItem(keyFor(userId));
  } catch {
    // Storage is blocked, so nothing was saved either.
  }
  window.dispatchEvent(new Event(CHANGED));
  if (saved) discardPasskey(saved.credentialId);
}

/**
 * Call this whenever the current password's salt is known. The account key survives a password
 * change, so a copy made with the old password would still open the vault.
 */
export function forgetOldDeviceUnlock(userId: string, passwordSalt: string) {
  const saved = parseDeviceUnlock(read(userId));
  if (!saved || saved.passwordSalt === passwordSalt) return false;
  forgetDeviceUnlock(userId);
  return true;
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Null while it is off in this browser. */
export const useDeviceUnlock = (userId: string) =>
  parseDeviceUnlock(useSyncExternalStore(subscribe, () => read(userId), () => null));

/** Whether this device can check a person. Not yet whether its passkeys can give out a secret. */
export async function canCheckPerson() {
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false; // No passkeys here, or the page is not on HTTPS.
  }
}

type Signals = {
  signalUnknownCredential?: (about: { rpId: string; credentialId: string }) => Promise<void>;
};
/** Asks the device to remove a passkey that opens nothing any more. Not every browser can. */
export function discardPasskey(credentialId: string) {
  if (typeof PublicKeyCredential === "undefined") return;
  const { signalUnknownCredential } = PublicKeyCredential as Signals;
  signalUnknownCredential
    ?.call(PublicKeyCredential, { rpId: window.location.hostname, credentialId })
    .catch(() => {});
}

const secretFrom = (credential: PublicKeyCredential) => {
  const first = credential.getClientExtensionResults().prf?.results?.first;
  if (!first) return null;
  const bytes = ArrayBuffer.isView(first)
    ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength)
    : new Uint8Array(first);
  return bytes.length === 32 ? Uint8Array.from(bytes) : null;
};

/** Shows the device's own prompt. Null if its passkeys cannot give out a secret. */
export async function askDevice(
  { credentialId, salt }: Pick<DeviceUnlock, "credentialId" | "salt">,
  signal: AbortSignal,
) {
  const credential = (await navigator.credentials.get({
    signal,
    publicKey: {
      // Nobody checks the answer's signature: the secret is what proves the person was here.
      challenge: randomBytes(32),
      allowCredentials: [
        { type: "public-key", id: fromBase64Url(credentialId), transports: ["internal"] },
      ],
      userVerification: "required",
      extensions: { prf: { eval: { first: fromBase64Url(salt) } } },
    },
  })) as PublicKeyCredential | null;
  return credential && secretFrom(credential);
}

/** Makes the passkey. Null if this browser or device cannot do it. */
export async function makePasskey(email: string, signal: AbortSignal) {
  const salt = randomBytes(32);
  const credential = (await navigator.credentials.create({
    signal,
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: "Lokso" },
      // Random, so a passkey for another device in the same Apple or Google account stays.
      user: { id: randomBytes(16), name: email, displayName: email },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "discouraged",
        userVerification: "required",
      },
      attestation: "none",
      extensions: { prf: { eval: { first: salt } } },
    },
  })) as PublicKeyCredential | null;
  if (!credential) return null;

  const made = { credentialId: toBase64Url(new Uint8Array(credential.rawId)), salt: toBase64Url(salt) };
  try {
    // Some devices give the secret straight away, others only when asked again.
    const enabled = credential.getClientExtensionResults().prf?.enabled;
    const secret = secretFrom(credential) ?? (enabled ? await askDevice(made, signal) : null);
    if (secret) return { ...made, secret };
  } catch (error) {
    discardPasskey(made.credentialId);
    throw error;
  }
  discardPasskey(made.credentialId);
  return null;
}

/** The person pressed Cancel, waited too long or was not recognised. Browsers do not say which. */
export const wasRefused = (error: unknown) =>
  error instanceof DOMException && ["NotAllowedError", "AbortError"].includes(error.name);
