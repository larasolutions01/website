/** Sends one email through Resend. Emails to clients go only when a person presses Send; the other use is a staff member's own password link. */
type Env = Record<string, string | undefined>;

/** The address emails come from, or null if email isn't set up. */
export const emailFrom = (env: Env = process.env) => (env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()) || null;

export interface Mail {
  /** The same id never sends twice, even if the request is repeated. */
  request: string;
  to: string;
  cc?: string | null;
  replyTo?: string | null;
  subject: string;
  body: string;
  file?: { name: string; bytes: Uint8Array };
}
export type Sent = { ok: true; id: string | null } | { ok: false; error: string };

export async function sendMail(m: Mail, env: Env = process.env): Promise<Sent> {
  const from = emailFrom(env);
  if (!from) return { ok: false, error: "Email isn't set up" };
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`, "Content-Type": "application/json", "Idempotency-Key": m.request },
      body: JSON.stringify({
        from, to: [m.to], ...(m.cc ? { cc: [m.cc] } : {}), ...(m.replyTo ? { reply_to: m.replyTo } : {}), subject: m.subject, text: m.body,
        ...(m.file ? { attachments: [{ filename: m.file.name, content: Buffer.from(m.file.bytes).toString("base64") }] } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { ok: false, error: "The email service didn't answer, so it may or may not have been sent. Check with the client before sending again." };
  }
  if (!res.ok) return { ok: false, error: `The email service refused it (${res.status}). It was not sent.` };
  const reply = (await res.json().catch(() => null)) as { id?: string } | null;
  return { ok: true, id: reply?.id ?? null };
}
