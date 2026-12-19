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

/** Without a Resend key, admins send invite links themselves. */
export const emailIsOn = () => Boolean(process.env.RESEND_API_KEY);

/** Null if a setting is missing or wrong. */
export function emailSettings(): Settings | null {
  const { RESEND_API_KEY: key, EMAIL_FROM: from, APP_URL } = process.env;
  // From our own settings, never the request: a forged Host header could send the token elsewhere.
  const origin = originOf(APP_URL);
  return key && from && origin ? { key, from, origin } : null;
}

/**
 * Sends an invite through Resend. False if it did not work. Logs only the status: the request
 * holds the invite link, and Resend can repeat parts of it in an error.
 */
export async function sendInvite(
  { key, from, origin }: Settings,
  { to, token, days }: { to: string; token: string; days: number },
): Promise<boolean> {
  const link = `${origin}/sign-up#invite=${token}`;
  const intro = "You’ve been invited to join your team on Lokso, where it keeps its passwords safe.";
  const note = `This link works once, for ${days} days, and only for this email address. Don’t forward it: anyone who has it could join as you. If you weren’t expecting this, you can ignore it.`;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "You’re invited to Lokso",
        text: `${intro}\n\nCreate your account:\n${link}\n\nIt takes about two minutes. Have your phone nearby.\n\n${note}\n`,
        // Nothing here was typed by a person, so there is nothing to escape.
        html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1e1b2e;max-width:480px;margin:0 auto;padding:24px">
<h1 style="font-size:24px;margin:0 0 16px">Join your team on Lokso</h1>
<p>${intro}</p>
<p style="margin:24px 0"><a href="${link}" style="display:inline-block;background:#6d28d9;color:#ffffff;padding:12px 20px;border-radius:8px;font-weight:bold;text-decoration:none">Create your account</a></p>
<p>It takes about two minutes. Have your phone nearby.</p>
<p style="font-size:14px;color:#5f5a78">${note}</p>
</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) console.error(`Invite email failed (${response.status})`);
    return response.ok;
  } catch {
    console.error("Invite email failed (no answer)");
    return false;
  }
}
