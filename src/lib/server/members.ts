/**
 * LARA AI member directory for the admin area (server-only).
 *
 * One row per member who completed sign-up (lara_ai_profiles), joined with:
 *  - their Supabase Auth account (confirmed, last sign-in),
 *  - their tool usage (results, last used, favourite tool) — counts only,
 *  - their sign-up lead (pipeline stage and how they first arrived).
 * Plus accounts that started sign-up but never completed it.
 */
import { classifyChannel, cleanAttribution, type Channel } from "@/lib/attribution";
import { leadSource, listLeads, type AdminLead } from "@/lib/server/leads-store";
import { serviceRest, serviceSelect } from "@/lib/server/supabase-admin";
import { USAGE_TABLE } from "@/lib/server/usage";
import { PROFILES_TABLE } from "@/lib/lara-ai/server/supabase";
import { loadAccounts } from "@/lib/server/insights/data";
import type { AccountRow } from "@/lib/server/insights/compute";

type Env = Record<string, string | undefined>;
interface Opts {
  env?: Env;
  fetchImpl?: typeof fetch;
}

export interface ProfileRecord {
  id: string;
  email: string;
  full_name: string;
  business_name: string | null;
  phone: string | null;
  newsletter: boolean;
  signup_method: string;
  created_at: string;
}

export interface MemberRecord {
  id: string;
  name: string;
  email: string;
  business: string;
  phone: string;
  newsletter: boolean;
  method: "Email" | "Google";
  joinedAt: string;
  lastSignInAt: string | null;
  results: number;
  lastUsedAt: string | null;
  favouriteTool: string | null;
  stage: string | null;
  channel: Channel;
  campaign: string | null;
}

export interface IncompleteAccount {
  email: string;
  method: "Email" | "Google";
  createdAt: string;
  confirmed: boolean;
}

export interface UsageLite {
  user_id: string | null;
  tool: string;
  created_at: string;
}

const methodOf = (m: string | undefined): "Email" | "Google" => (m === "google" ? "Google" : "Email");

/** Join the sources into member rows, newest first (pure, for tests). */
export function mergeMembers(profiles: ProfileRecord[], accounts: AccountRow[] | null, usage: UsageLite[] | null, signupLeads: AdminLead[]) {
  const accById = new Map((accounts ?? []).map((a) => [a.id, a]));
  const leadByEmail = new Map<string, AdminLead>();
  for (const l of signupLeads) if (!leadByEmail.has(l.email.toLowerCase())) leadByEmail.set(l.email.toLowerCase(), l);

  const use = new Map<string, { results: number; last: string; tools: Map<string, number> }>();
  for (const u of usage ?? []) {
    if (!u.user_id) continue;
    const e = use.get(u.user_id) ?? { results: 0, last: u.created_at, tools: new Map() };
    e.results += 1;
    if (u.created_at > e.last) e.last = u.created_at;
    e.tools.set(u.tool, (e.tools.get(u.tool) ?? 0) + 1);
    use.set(u.user_id, e);
  }

  const members: MemberRecord[] = profiles
    .map((p) => {
      const acc = accById.get(p.id);
      const u = use.get(p.id);
      const lead = leadByEmail.get(p.email.toLowerCase());
      const a = cleanAttribution(lead?.details?.attribution);
      const fav = u ? [...u.tools.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ?? null : null;
      return {
        id: p.id,
        name: p.full_name,
        email: p.email,
        business: p.business_name ?? "",
        phone: p.phone ?? "",
        newsletter: Boolean(p.newsletter),
        method: methodOf(p.signup_method),
        joinedAt: p.created_at,
        lastSignInAt: acc?.lastSignInAt ?? null,
        results: u?.results ?? 0,
        lastUsedAt: u?.last ?? null,
        favouriteTool: fav,
        stage: lead?.status ?? null,
        channel: lead ? classifyChannel(a) : "Unknown",
        campaign: a?.utmCampaign ?? null,
      };
    })
    .sort((x, y) => (x.joinedAt < y.joinedAt ? 1 : -1));

  const withProfile = new Set(profiles.map((p) => p.id));
  const incomplete: IncompleteAccount[] = (accounts ?? [])
    .filter((a) => !withProfile.has(a.id) && a.email && !a.staffOnly)
    .map((a) => ({ email: a.email!, method: methodOf(a.provider), createdAt: a.createdAt, confirmed: a.confirmed }))
    .sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1));

  return { members, incomplete };
}

export type MemberFilter = "all" | "newsletter" | "phone" | "active" | "google" | "email";
export const MEMBER_FILTERS: { key: MemberFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "newsletter", label: "Newsletter opt-in" },
  { key: "phone", label: "Has phone" },
  { key: "active", label: "Used a tool" },
  { key: "google", label: "Google" },
  { key: "email", label: "Email" },
];
export const isMemberFilter = (v: unknown): v is MemberFilter => MEMBER_FILTERS.some((f) => f.key === v);

/** Search (name, email, business, phone) and filter. */
export function filterMembers(members: MemberRecord[], { q = "", filter = "all" }: { q?: string; filter?: MemberFilter }) {
  const needle = q.trim().toLowerCase();
  return members.filter((m) => {
    if (filter === "newsletter" && !m.newsletter) return false;
    if (filter === "phone" && !m.phone) return false;
    if (filter === "active" && m.results === 0) return false;
    if (filter === "google" && m.method !== "Google") return false;
    if (filter === "email" && m.method !== "Email") return false;
    if (!needle) return true;
    return [m.name, m.email, m.business, m.phone].some((v) => v.toLowerCase().includes(needle));
  });
}

/** Load the member directory. Each source is optional; notes explain anything missing. */
export async function loadMembers(opts: Opts = {}) {
  const env = opts.env ?? process.env;
  const notes: string[] = [];
  if (!serviceRest(env)) {
    return { members: [] as MemberRecord[], incomplete: [] as IncompleteAccount[], notes: ["Add SUPABASE_SERVICE_ROLE_KEY (server-only) to see LARA AI members."] };
  }
  const [profiles, accounts, usage, leads] = await Promise.allSettled([
    serviceSelect<ProfileRecord>(PROFILES_TABLE, { select: "id,email,full_name,business_name,phone,newsletter,signup_method,created_at", order: "created_at.desc", limit: "5000" }, opts),
    loadAccounts(opts),
    serviceSelect<UsageLite>(USAGE_TABLE, { select: "user_id,tool,created_at", status: "eq.ok", order: "created_at.desc", limit: "50000" }, opts),
    leadSource(env) === "none" ? Promise.resolve([] as AdminLead[]) : listLeads({ type: "lara_ai_signup", limit: 5000 }, env),
  ]);
  if (profiles.status === "rejected") {
    const missing = /404|PGRST205/.test(String(profiles.reason?.message ?? profiles.reason));
    return {
      members: [] as MemberRecord[],
      incomplete: [] as IncompleteAccount[],
      notes: [missing ? "The LARA AI profiles table doesn't exist yet — run supabase/migrations/0002_lara_ai_profiles.sql." : `Couldn't load members: ${String(profiles.reason?.message ?? profiles.reason)}`],
    };
  }
  if (accounts.status === "rejected") notes.push("Couldn't read sign-in dates from Supabase Auth.");
  if (usage.status === "rejected") notes.push("Tool usage isn't available yet — run supabase/migrations/0003_insights.sql.");
  const merged = mergeMembers(
    profiles.value,
    accounts.status === "fulfilled" ? accounts.value : null,
    usage.status === "fulfilled" ? usage.value : null,
    leads.status === "fulfilled" ? leads.value : [],
  );
  return { ...merged, notes };
}

/** Newest members, for the dashboard card. */
export async function latestMembers(limit = 5, opts: Opts = {}) {
  if (!serviceRest(opts.env ?? process.env)) return null;
  try {
    return await serviceSelect<Pick<ProfileRecord, "full_name" | "business_name" | "signup_method" | "created_at" | "newsletter">>(
      PROFILES_TABLE,
      { select: "full_name,business_name,signup_method,created_at,newsletter", order: "created_at.desc", limit: String(limit) },
      opts,
    );
  } catch {
    return null;
  }
}

/** CSV of members (formula-injection safe), incl. the newsletter consent flag. */
export function membersToCsv(members: MemberRecord[]) {
  const cols: [keyof MemberRecord, string][] = [
    ["joinedAt", "joined_at"],
    ["name", "name"],
    ["email", "email"],
    ["phone", "phone"],
    ["business", "business"],
    ["method", "signup_method"],
    ["newsletter", "newsletter_opt_in"],
    ["lastSignInAt", "last_sign_in"],
    ["results", "ai_results"],
    ["lastUsedAt", "last_used"],
    ["favouriteTool", "favourite_tool"],
    ["stage", "lead_stage"],
    ["channel", "first_channel"],
    ["campaign", "campaign"],
  ];
  const esc = (v: unknown) => {
    const s = v == null ? "" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [cols.map(([, h]) => h).join(","), ...members.map((m) => cols.map(([k]) => esc(m[k])).join(","))].join("\n");
}
