"use client";

import { MIN_PASSWORD_LENGTH } from "@/lib/crypto/keys";
import { loadRater, STRONG_ENOUGH } from "@/lib/password-health";
import { PasswordField } from "./form-parts";

export type NewPassword = { password: string; repeat: string };

export async function checkNewPassword({ password, repeat }: NewPassword): Promise<string | null> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Please use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== repeat) return "The two passwords don’t match.";
  const rate = await loadRater();
  return rate(password) < STRONG_ENOUGH
    ? "That password is too easy to guess. Try four or five unrelated words."
    : null;
}

export function NewPasswordFields({
  value,
  onChange,
}: {
  value: NewPassword;
  onChange: (value: NewPassword) => void;
}) {
  return (
    <>
      <PasswordField
        label="Master password"
        hint={`At least ${MIN_PASSWORD_LENGTH} characters. Four or five random words work well. We can’t reset it for you.`}
        autoComplete="new-password"
        value={value.password}
        onChange={(event) => onChange({ ...value, password: event.target.value })}
      />
      <PasswordField
        label="Master password again"
        autoComplete="new-password"
        value={value.repeat}
        onChange={(event) => onChange({ ...value, repeat: event.target.value })}
      />
    </>
  );
}
