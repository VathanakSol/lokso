"use client";

import { encode } from "uqr";
import { CodeForm } from "./form-parts";

export type TotpSetup = { secret: string; email: string };

function QrCode({ value }: { value: string }) {
  const { data, size } = encode(value, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code for your authenticator app"
      className="size-48 rounded-xl border bg-white"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}

export function TotpSetupStep({
  setup,
  onCode,
}: {
  setup: TotpSetup;
  onCode: (code: string) => Promise<string | void>;
}) {
  const label = encodeURIComponent(`Lokso:${setup.email}`);
  const uri = `otpauth://totp/${label}?secret=${setup.secret}&issuer=Lokso`;
  return (
    <div className="grid gap-5">
      <div className="grid justify-items-center gap-4 rounded-2xl bg-muted p-5">
        <QrCode value={uri} />
        <p className="text-center text-sm text-muted-foreground">
          Can’t scan it? Type this into your app:
          <span
            data-testid="totp-secret"
            className="mt-1 block font-mono font-semibold break-all text-foreground"
          >
            {setup.secret.match(/.{1,4}/g)!.join(" ")}
          </span>
        </p>
      </div>
      <CodeForm label="Enter the 6-digit code it shows" submitLabel="Continue" onCode={onCode} />
    </div>
  );
}
