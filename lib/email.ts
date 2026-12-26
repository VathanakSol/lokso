import "server-only";

type Settings = { key: string; from: string; origin: string };

/** Null if the address could not be used in a link. Plain HTTP is for local development only. */
function originOf(address: string | undefined) {
  if (!address || !URL.canParse(address)) return null;
  const { protocol, hostname, origin } = new URL(address);
  return protocol === "https:" || (protocol === "http:" &&
      hostname === "localhost" &&
      process.env.NODE_ENV !== "production")
    ? origin
    : null;
}

/** "name@example.com" or "Lokso <name@example.com>". Resend refuses anything else. */
function isSender(from: string) {
  const address = /^[^<>]*<([^<>]*)>$/.exec(from)?.[1] ?? from;
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(address);
}

/** Without a Resend key, admins send invite links themselves. */
export const emailIsOn = () => Boolean(process.env.RESEND_API_KEY);

/** Null if a setting is missing or wrong. */
export function emailSettings(): Settings | null {
  const { RESEND_API_KEY: key, EMAIL_FROM: from, APP_URL } = process.env;
  // From our own settings, never the request: a forged Host header could send the token elsewhere.
  const origin = originOf(APP_URL);
  return key && from && isSender(from) && origin ? { key, from, origin } : null;
}

/**
 * Sends one email through Resend. False if it did not work. Logs only the status: the request can
 * hold an invite link, and Resend can repeat parts of it in an error.
 */
async function send(
  { key, from }: Settings,
  what: string,
  { to, ...email }: { to: string; subject: string; text: string; html: string },
): Promise<boolean> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], ...email }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) console.error(`${what} email failed (${response.status})`);
    return response.ok;
  } catch {
    console.error(`${what} email failed (no answer)`);
    return false;
  }
}

// Nothing in these emails was typed by a person, so there is nothing to escape. Keep it that way.
const page = (
  title: string,
  body: string,
  button: { href: string; label: string },
  note: string,
) => `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1e1b2e;max-width:480px;margin:0 auto;padding:24px">
<h1 style="font-size:24px;margin:0 0 16px">${title}</h1>
${body}
<p style="margin:24px 0"><a href="${button.href}" style="display:inline-block;background:#6d28d9;color:#ffffff;padding:12px 20px;border-radius:8px;font-weight:bold;text-decoration:none">${button.label}</a></p>
<p style="font-size:14px;color:#5f5a78">${note}</p>
</div>`;

export async function sendInvite(
  settings: Settings,
  { to, token, days }: { to: string; token: string; days: number },
): Promise<boolean> {
  const link = `${settings.origin}/sign-up#invite=${token}`;
  const intro = "You’ve been invited to join your team on Lokso, where it keeps its passwords safe.";
  const ready = "It takes about two minutes. Have your phone nearby.";
  const note = `This link works once, for ${days} days, and only for this email address. Don’t forward it: anyone who has it could join as you. If you weren’t expecting this, you can ignore it.`;
  const button = { href: link, label: "Create your account" };
  return send(settings, "Invite", {
    to,
    subject: "You’re invited to Lokso",
    text: `${intro}\n\nCreate your account:\n${link}\n\n${ready}\n\n${note}\n`,
    html: page("Join your team on Lokso", `<p>${intro}</p><p>${ready}</p>`, button, note),
  });
}

const CHANGE =
  "Not you? Open Lokso and change your master password now. That signs out every other device. Then change the passwords in your vault.";
const PHONE =
  "Not you? Change your master password, connect your phone again and make new backup codes. Then change the passwords in your vault. If you can’t sign in, tell your admin right away.";
const STOP =
  "Not you? Someone knows your master password. Sign in with your phone or a backup code now, which stops this. Then change your master password. If you can’t sign in, call your admin right away: they can stop it under Security.";

/** What happened, and what to do if it was not them. */
const ALERTS = {
  password_accepted: {
    title: "Your master password was used in a new browser",
    what: "Someone entered your master password in a browser you haven’t used before. They still need a code from your phone or a backup code to get in.",
    advice: CHANGE,
  },
  recovery_key_accepted: {
    title: "Your recovery key was used",
    what: "Someone entered your recovery key. They still need a code from your phone or a backup code to get in.",
    advice:
      "Not you? Someone has your recovery key. Choose Forgot password? when you sign in and use the key yourself, with a code. That makes a new key and cancels this one.",
  },
  signed_in: {
    title: "New sign-in to your account",
    what: "Your account was signed in to from a browser you haven’t used before.",
    advice: CHANGE,
  },
  wrong_passwords: {
    title: "Someone is trying to get into your account",
    what: "There were several tries with a wrong password or recovery key.",
    advice: "Not you? If your master password is used anywhere else, change it.",
  },
  wrong_codes: {
    title: "Someone may know your master password",
    what: "There were several tries with a wrong phone code. To get that far, they needed your master password or recovery key.",
    advice: `${CHANGE} If someone has your recovery key, choose Forgot password? when you sign in and use it yourself: that makes a new one.`,
  },
  account_recovered: {
    title: "Your recovery key was used to get into your account",
    what: "A new master password was set with your recovery key.",
    advice: PHONE,
  },
  password_changed: {
    title: "Your master password was changed",
    what: "Every other device was signed out.",
    advice: "Not you? Choose Forgot password? when you sign in and use your recovery key. Tell your admin too.",
  },
  phone_changed: {
    title: "A new phone was connected to your account",
    what: "Codes from your old phone don’t work any more.",
    advice: PHONE,
  },
  backup_code_used: {
    title: "A backup code was used",
    what: "One of your backup codes was used in place of a phone code.",
    advice: PHONE,
  },
  backup_codes_renewed: {
    title: "New backup codes were made",
    what: "Your old backup codes don’t work any more.",
    advice: PHONE,
  },
  phone_reset_asked: {
    title: "Someone asked to replace your phone",
    what: "They entered your master password and said your phone and backup codes are lost. Nothing has changed yet: an admin has to approve it first.",
    advice: STOP,
  },
  phone_reset_approved: {
    title: "Your phone can be replaced in 24 hours",
    what: "An admin approved the request to connect a new phone. From 24 hours after this, it can be done with your master password and the reset code.",
    advice: STOP,
  },
  phone_reset_used: {
    title: "Your phone was replaced",
    what: "A new phone was connected with a reset code. Your old phone and backup codes don’t work any more.",
    advice:
      "Not you? Tell your admin right away, so they can turn your account off. Then change the passwords in your vault on the sites themselves.",
  },
  phone_reset_to_approve: {
    title: "A teammate lost their phone",
    what: "Someone on your team asked to connect a new phone, because theirs and their backup codes are lost. Open Security in Lokso to see who.",
    advice:
      "Speak to them first, in person or on a call you made. Don’t approve it because of a message or an email.",
  },
};
export type AlertEmail = keyof typeof ALERTS;

/** Says nothing about what is in the vault, because others may be able to read the email. */
export async function sendAlert(
  settings: Settings,
  to: string,
  kind: AlertEmail,
): Promise<boolean> {
  const { title, what, advice } = ALERTS[kind];
  const when = `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const link = `${settings.origin}/security`;
  const note =
    "You get this because you have an account on your team’s Lokso. These emails can’t be turned off there, so that someone who gets in can’t hide it from you.";
  const button = { href: link, label: "Open Lokso" };
  return send(settings, "Security", {
    to,
    subject: `Lokso: ${title}`,
    text: `${title}\n\n${what}\n${when}\n\n${advice}\n\nOpen Lokso:\n${link}\n\n${note}\n`,
    html: page(title, `<p>${what}</p><p>${when}</p><p>${advice}</p>`, button, note),
  });
}
