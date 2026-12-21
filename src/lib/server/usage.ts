/**
 * LARA AI usage records — one row per AI generation (supabase/migrations/0003).
 *
 * Stores only: when, which member, which tool, the outcome, token counts and
 * the estimated cost. Never the text a member typed or the AI's answer.
 * Powers the admin dashboard (popular tools, active members, AI cost).
 */
import { PRICE_PER_M } from "@/lib/ai-tools/server/limits";
import type { AiUsage } from "@/lib/server/gemini";
import { serviceRest } from "./supabase-admin";

type Env = Record<string, string | undefined>;

export const USAGE_TABLE = "lara_ai_usage";

/** Estimated cost at the paid-tier price (USD). The free tier costs nothing. */
export const estimateCostUsd = (u: AiUsage) => (u.inputTokens * PRICE_PER_M.input + u.outputTokens * PRICE_PER_M.output) / 1_000_000;

export interface UsageEvent {
  userId: string | null;
  tool: string;
  /** "ok" or the error code (blocked, incomplete, timeout, upstream, daily_limit…). */
  status: string;
  usage?: AiUsage;
  model?: string;
}

/**
 * Save one usage record. Best-effort: never throws and never delays a member
 * for long (short timeout). Skipped when Supabase service access isn't set up.
 */
export async function recordUsage(e: UsageEvent, { env = process.env, fetchImpl = fetch }: { env?: Env; fetchImpl?: typeof fetch } = {}) {
  const svc = serviceRest(env);
  if (!svc) return false;
  const usage = e.usage ?? { inputTokens: 0, outputTokens: 0 };
  try {
    const res = await fetchImpl(`${svc.url}/rest/v1/${USAGE_TABLE}`, {
      method: "POST",
      headers: { ...svc.headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        user_id: e.userId,
        tool: e.tool.slice(0, 60),
        status: e.status.slice(0, 40),
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        cost_usd: Number(estimateCostUsd(usage).toFixed(6)),
        model: e.model?.slice(0, 80) ?? null,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) console.warn(`[usage] record failed: Supabase responded ${res.status}`);
    return res.ok;
  } catch (err) {
    console.warn("[usage] record failed", (err as Error).message);
    return false;
  }
}
