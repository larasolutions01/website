/**
 * Admin insights — data loading (server-only). Each source is optional: when
 * one isn't set up yet, the dashboard shows what it can plus a setup note.
 */
import { leadSource, listLeads, type AdminLead } from "@/lib/server/leads-store";
import { serviceRest, serviceSelect } from "@/lib/server/supabase-admin";
import { USAGE_TABLE } from "@/lib/server/usage";
import { PROFILES_TABLE } from "@/lib/lara-ai/server/supabase";
import { usageGuard } from "@/lib/ai-tools/server/limits";
import { buildInsights, windowFor, type AccountRow, type InsightsInput, type MemberRow, type RangeKey, type UsageRow } from "./compute";

type Env = Record<string, string | undefined>;
interface Opts {
  env?: Env;
  fetchImpl?: typeof fetch;
}

const since = (d: Date | null): Record<string, string> => (d ? { created_at: `gte.${d.toISOString()}` } : {});
const missingTable = (e: unknown) => /responded 404|PGRST205|does not exist/i.test(String((e as Error)?.message ?? e));

async function loadMembers(from: Date | null, opts: Opts): Promise<MemberRow[]> {
  const rows = await serviceSelect<{ id: string; created_at: string; signup_method: string; newsletter: boolean }>(
    PROFILES_TABLE,
    { select: "id,created_at,signup_method,newsletter", order: "created_at.desc", limit: "10000", ...since(from) },
    opts,
  );
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at, signupMethod: r.signup_method, newsletter: Boolean(r.newsletter) }));
}

async function countMembers({ env = process.env, fetchImpl = fetch }: Opts): Promise<number | null> {
  const svc = serviceRest(env);
  if (!svc) return null;
  const res = await fetchImpl(`${svc.url}/rest/v1/${PROFILES_TABLE}?select=id&limit=1`, {
    headers: { ...svc.headers, Prefer: "count=exact" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const total = Number(res.headers.get("content-range")?.split("/")[1]);
  return Number.isFinite(total) ? total : null;
}

/** Supabase Auth accounts (created / confirmed / last sign-in), up to 10,000. */
export async function loadAccounts({ env = process.env, fetchImpl = fetch }: Opts = {}): Promise<AccountRow[]> {
  const svc = serviceRest(env);
  if (!svc) throw new Error("not configured");
  const out: AccountRow[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetchImpl(`${svc.url}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers: svc.headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Supabase Auth responded ${res.status}`);
    const body = (await res.json()) as {
      users?: { id: string; email?: string; created_at: string; email_confirmed_at?: string | null; confirmed_at?: string | null; last_sign_in_at?: string | null; app_metadata?: { provider?: string; staff_only?: boolean } }[];
    };
    const users = body.users ?? [];
    for (const u of users)
      out.push({
        id: u.id,
        email: u.email,
        provider: u.app_metadata?.provider,
        createdAt: u.created_at,
        confirmed: Boolean(u.email_confirmed_at || u.confirmed_at),
        lastSignInAt: u.last_sign_in_at ?? null,
        ...(u.app_metadata?.staff_only ? { staffOnly: true } : {}),
      });
    if (users.length < 1000) break;
  }
  return out;
}

async function loadUsage(from: Date | null, opts: Opts): Promise<UsageRow[]> {
  const rows = await serviceSelect<{ created_at: string; user_id: string | null; tool: string; status: string; input_tokens: number; output_tokens: number; cost_usd: number | string }>(
    USAGE_TABLE,
    { select: "created_at,user_id,tool,status,input_tokens,output_tokens,cost_usd", order: "created_at.desc", limit: "20000", ...since(from) },
    opts,
  );
  return rows.map((r) => ({
    createdAt: r.created_at,
    userId: r.user_id,
    tool: r.tool,
    status: r.status,
    inputTokens: Number(r.input_tokens) || 0,
    outputTokens: Number(r.output_tokens) || 0,
    costUsd: Number(r.cost_usd) || 0,
  }));
}

/** Load everything the dashboard needs for a range and compute the insights. */
export async function loadInsights(range: RangeKey, now = new Date(), opts: Opts = {}) {
  const env = opts.env ?? process.env;
  const { prevFrom, from } = windowFor(range, now);
  const loadFrom = prevFrom ?? from; // include the previous window for comparisons
  const notes: string[] = [];
  const source = leadSource(env);

  let leads: AdminLead[] = [];
  if (source === "none") notes.push("Lead storage isn't configured, so enquiries can't be counted. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  else {
    try {
      leads = await listLeads({ since: loadFrom?.toISOString(), limit: 5000 }, env);
    } catch (e) {
      notes.push(missingTable(e) ? "The leads table doesn't exist yet — run supabase/migrations/0001_leads.sql." : `Couldn't load leads: ${(e as Error).message}`);
    }
  }

  let members: MemberRow[] | null = null;
  let membersTotal: number | null = null;
  let accounts: AccountRow[] | null = null;
  let usage: UsageRow[] | null = null;
  if (!serviceRest(env)) {
    notes.push("Add SUPABASE_SERVICE_ROLE_KEY (server-only) to see LARA AI members, tool usage and AI cost.");
  } else {
    const [m, t, a, u] = await Promise.allSettled([loadMembers(loadFrom, opts), countMembers(opts), loadAccounts(opts), loadUsage(loadFrom, opts)]);
    if (m.status === "fulfilled") members = m.value;
    else notes.push(missingTable(m.reason) ? "The LARA AI profiles table doesn't exist yet — run supabase/migrations/0002_lara_ai_profiles.sql." : `Couldn't load LARA AI members: ${String(m.reason?.message ?? m.reason)}`);
    if (t.status === "fulfilled") membersTotal = t.value;
    if (a.status === "fulfilled") accounts = a.value;
    if (u.status === "fulfilled") usage = u.value;
    else notes.push(missingTable(u.reason) ? "The usage table doesn't exist yet — run supabase/migrations/0003_insights.sql." : `Couldn't load AI usage: ${String(u.reason?.message ?? u.reason)}`);
  }

  const { dailyLimit, dailyBudgetUsd, perMemberDaily } = usageGuard().snapshot();
  const input: InsightsInput = { now, range, leads, members, membersTotal, accounts, usage, limits: { dailyLimit, dailyBudgetUsd, perMemberDaily } };
  return { insights: buildInsights(input), notes, leadSource: source };
}
