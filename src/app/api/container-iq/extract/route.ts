import { AI_FILE_TYPES, AI_LIMITS, AI_RESPONSE_SCHEMA, AI_SYSTEM, parseAiResponse } from "@/lib/container-iq/import/ai";
import { usageGuard } from "@/lib/ai-tools/server/limits";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import { AiToolError, generateJson, geminiConfigured } from "@/lib/server/gemini";
import { recordUsage } from "@/lib/server/usage";

/**
 * POST /api/container-iq/extract — the AI step of the ContainerIQ cargo import.
 * Called automatically when the in-browser reader can't find the package sizes
 * (unless the visitor switched that off), or from the "Read it with AI" button.
 *
 * Body: { text?: string } (document text) or { file?: { mimeType, data } } (a scanned
 * PDF or a photo, base64), plus an empty `website` honeypot. Returns { items, notes }.
 * The document is sent to Google Gemini and never stored by LARA Solutions;
 * only a usage record (outcome and token counts) is kept.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_CHARS = Math.ceil((AI_LIMITS.maxPdfBytes * 4) / 3) + 20_000;

// ContainerIQ's AI steps are limited per visitor (IP), on top of the site-wide AI caps.
const burst = createRateLimiter({ limit: 5, windowMs: 60_000 });
const daily = createRateLimiter({ limit: Number(process.env.CONTAINER_IQ_AI_DAILY_PER_IP) || 15, windowMs: 24 * 3600 * 1000 });

const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const MESSAGES = {
  unavailable: "AI reading isn't available right now. Please enter the cargo manually or try a different file.",
  burst: "Please wait a minute before reading another document with AI.",
  daily: "You've reached today's limit for AI document reading. Please try again tomorrow or enter the cargo manually.",
  site: "Today's AI reading limit has been reached. Please try again tomorrow or enter the cargo manually.",
  blocked: "The AI couldn't read this document. Please enter the cargo manually.",
  incomplete: "The AI's answer came back incomplete. Please try again.",
  timeout: "The AI took too long to read this document. Try a shorter document, or enter the cargo manually.",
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
  if (raw.length > MAX_BODY_CHARS) return reply(413, { error: "That document is too large for AI reading (max 4 MB).", code: "too_large" });
  let body: { text?: unknown; pdfBase64?: unknown; file?: { mimeType?: unknown; data?: unknown }; website?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return reply(400, { error: "Invalid request.", code: "invalid" });
  }
  if (typeof body.website === "string" && body.website.trim()) return reply(400, { error: "Invalid request.", code: "invalid" });

  const text = typeof body.text === "string" ? body.text.slice(0, AI_LIMITS.maxTextChars).trim() : "";
  // A scanned PDF or a photo (older clients send pdfBase64).
  const fileType = typeof body.file?.mimeType === "string" ? body.file.mimeType : typeof body.pdfBase64 === "string" ? "application/pdf" : "";
  const fileData = (typeof body.file?.data === "string" ? body.file.data : typeof body.pdfBase64 === "string" ? body.pdfBase64 : "").replace(/\s+/g, "");
  if (!text && !fileData) return reply(400, { error: "Nothing to read.", code: "invalid" });
  if (fileData) {
    const sigs = AI_FILE_TYPES[fileType];
    if (!sigs || !sigs.some((s) => fileData.startsWith(s))) return reply(400, { error: "Please send a PDF or a photo (JPG, PNG, WebP or HEIC).", code: "invalid" });
    if ((fileData.length * 3) / 4 > AI_LIMITS.maxPdfBytes) return reply(413, { error: "That file is too large for AI reading (max 4 MB).", code: "too_large" });
  }

  const ip = clientIp(request.headers);
  const b = burst.check(ip);
  if (!b.allowed) return reply(429, { error: MESSAGES.burst, code: "rate_limited" }, { "Retry-After": String(b.retryAfterSeconds) });
  const d = daily.check(ip);
  if (!d.allowed) return reply(429, { error: MESSAGES.daily, code: "daily_limit" });
  const guard = usageGuard();
  if (!guard.reserveSite()) return reply(429, { error: MESSAGES.site, code: "daily_limit" });

  const usageBase = { userId: null, tool: "container-iq-import", model: process.env.GEMINI_MODEL?.trim() || undefined };
  try {
    const { data, usage, model } = await generateJson({
      system: AI_SYSTEM,
      prompt: fileData
        ? `Extract the cargo package lines from the attached ${fileType === "application/pdf" ? "document" : "photo of a document"}.`
        : `Extract the cargo package lines from this document text:\n\n<document>\n${text}\n</document>`,
      schema: AI_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
      maxOutputTokens: 6000,
      attachments: fileData ? [{ mimeType: fileType, data: fileData }] : undefined,
      timeoutMs: 9500,
    });
    guard.record(usage);
    const out = parseAiResponse(data);
    await recordUsage({ ...usageBase, model, status: "ok", usage });
    return reply(200, out);
  } catch (e) {
    const err = e instanceof AiToolError ? e : new AiToolError("upstream", String(e));
    console.error("[container-iq] AI extract failed", { code: err.code, message: err.message });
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
