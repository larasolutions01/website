import { ADVICE_SUMMARY, ADVISE_LIMITS, ADVISE_RESPONSE_SCHEMA, ADVISE_SYSTEM, parseAdviseResponse } from "@/lib/container-iq/advise-ai";
import { usageGuard } from "@/lib/ai-tools/server/limits";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import { AiToolError, generateJson, geminiConfigured } from "@/lib/server/gemini";
import { recordUsage } from "@/lib/server/usage";

/**
 * POST /api/container-iq/advise — the optional "Explain with AI" step of the
 * ContainerIQ container advisor. Only called when the visitor asks for it.
 *
 * Body: { summary } (the container options the browser already calculated: numbers,
 * container types and cargo names), plus an empty `website` honeypot. Returns
 * { headline, points, tip? }. The summary is sent to Google Gemini and not stored by
 * LARA Solutions; only a usage record (outcome and token counts) is kept.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ContainerIQ's AI steps are limited per visitor (IP), on top of the site-wide AI caps.
const burst = createRateLimiter({ limit: 4, windowMs: 60_000 });
const daily = createRateLimiter({ limit: Number(process.env.CONTAINER_IQ_ADVISE_DAILY_PER_IP) || 15, windowMs: 24 * 3600 * 1000 });

const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const MESSAGES = {
  unavailable: "AI explanations aren't available right now. The recommendation above doesn't need them.",
  burst: "Please wait a minute before asking the AI again.",
  daily: "You've reached today's limit for AI explanations. Please try again tomorrow.",
  site: "Today's AI limit has been reached. Please try again tomorrow.",
  blocked: "The AI couldn't explain this result. The recommendation above still stands.",
  incomplete: "The AI's answer came back incomplete. Please try again.",
  timeout: "The AI took too long to answer. Please try again.",
  upstream: "The AI service is temporarily unavailable. Please try again in a moment.",
};

export async function POST(request: Request) {
  // Only accept calls from this website's own pages.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return reply(403, { error: "Forbidden.", code: "forbidden" });
    } catch {
      return reply(403, { error: "Forbidden.", code: "forbidden" });
    }
  }
  if (!geminiConfigured()) return reply(503, { error: MESSAGES.unavailable, code: "unavailable" });

  const raw = await request.text();
  if (raw.length > ADVISE_LIMITS.maxBodyChars) return reply(413, { error: "That's too much to explain at once.", code: "too_large" });
  let body: { summary?: unknown; website?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return reply(400, { error: "Invalid request.", code: "invalid" });
  }
  if (typeof body.website === "string" && body.website.trim()) return reply(400, { error: "Invalid request.", code: "invalid" });
  const parsed = ADVICE_SUMMARY.safeParse(body.summary);
  if (!parsed.success) return reply(400, { error: "Invalid request.", code: "invalid" });

  const ip = clientIp(request.headers);
  const b = burst.check(ip);
  if (!b.allowed) return reply(429, { error: MESSAGES.burst, code: "rate_limited" }, { "Retry-After": String(b.retryAfterSeconds) });
  const d = daily.check(ip);
  if (!d.allowed) return reply(429, { error: MESSAGES.daily, code: "daily_limit" });
  const guard = usageGuard();
  if (!guard.reserveSite()) return reply(429, { error: MESSAGES.site, code: "daily_limit" });

  const usageBase = { userId: null, tool: "container-iq-advise", model: process.env.GEMINI_MODEL?.trim() || undefined };
  try {
    const { data, usage, model } = await generateJson({
      system: ADVISE_SYSTEM,
      prompt: `Explain these container options to the shipper:\n\n<results>\n${JSON.stringify(parsed.data)}\n</results>`,
      schema: ADVISE_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
      maxOutputTokens: 1500,
      timeoutMs: 9500,
    });
    guard.record(usage);
    const out = parseAdviseResponse(data);
    await recordUsage({ ...usageBase, model, status: "ok", usage });
    return reply(200, out);
  } catch (e) {
    const err = e instanceof AiToolError ? e : new AiToolError("bad_response", String(e));
    console.error("[container-iq] AI advise failed", { code: err.code, message: err.message });
    await recordUsage({ ...usageBase, status: err.code === "quota" ? "daily_limit" : err.code });
    switch (err.code) {
      case "quota":
        guard.exhaust();
        return reply(429, { error: MESSAGES.site, code: "daily_limit" });
      case "not_configured":
        return reply(503, { error: MESSAGES.unavailable, code: "unavailable" });
      case "blocked":
        return reply(422, { error: MESSAGES.blocked, code: "blocked" });
      case "truncated":
      case "bad_response":
        return reply(502, { error: MESSAGES.incomplete, code: "incomplete" });
      case "timeout":
        return reply(504, { error: MESSAGES.timeout, code: "timeout" });
      default:
        return reply(502, { error: MESSAGES.upstream, code: "upstream" });
    }
  }
}
