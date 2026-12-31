/**
 * Admin insights — pure calculations (no I/O), so every number is testable.
 * Inputs come from ./data.ts (leads, LARA AI members, accounts, usage records).
 * Days are counted in India time (IST) because that's where the team works.
 */
import { classifyChannel, cleanAttribution, referrerHost, type Channel } from "@/lib/attribution";
import type { AdminLead } from "@/lib/server/leads-store";

export type RangeKey = "7d" | "30d" | "90d" | "all";
export const RANGES: Record<RangeKey, { label: string; days: number | null }> = {
  "7d": { label: "Last 7 days", days: 7 },
  "30d": { label: "Last 30 days", days: 30 },
  "90d": { label: "Last 90 days", days: 90 },
  all: { label: "All time", days: null },
};
export const isRangeKey = (v: unknown): v is RangeKey => typeof v === "string" && v in RANGES;

const DAY = 24 * 3600 * 1000;
const IST = 5.5 * 3600 * 1000;
/** Calendar day in IST, e.g. "2026-11-12". */
export const istDay = (t: number | string | Date) => new Date(new Date(t).getTime() + IST).toISOString().slice(0, 10);

/** Start of the selected window and of the equal-length window before it (for comparisons). */
export function windowFor(range: RangeKey, now: Date) {
  const days = RANGES[range].days;
  if (!days) return { from: null as Date | null, prevFrom: null as Date | null };
  const from = new Date(now.getTime() - days * DAY);
  return { from, prevFrom: new Date(from.getTime() - days * DAY) };
}

export const ENQUIRY_TYPES = ["contact", "roadmap", "assistant"] as const;
export type LeadKind = "enquiry" | "lara_ai_signup" | "newsletter";
export const kindOf = (type: string): LeadKind => (type === "newsletter" ? "newsletter" : type === "lara_ai_signup" ? "lara_ai_signup" : "enquiry");

export interface MemberRow {
  /** Account id (same as the auth user id). */
  id: string;
  createdAt: string;
  signupMethod: string;
  newsletter: boolean;
}
export interface AccountRow {
  id: string;
  createdAt: string;
  confirmed: boolean;
  lastSignInAt: string | null;
  email?: string;
  provider?: string;
  /** Created for the admin area, not by an AI Lab sign-up. */
  staffOnly?: boolean;
}
export interface UsageRow {
  createdAt: string;
  userId: string | null;
  tool: string;
  status: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface InsightsInput {
  now: Date;
  range: RangeKey;
  /** Leads since the start of the previous window (or all, for "all"). */
  leads: AdminLead[];
  /** null = not available (Supabase service access not configured or table missing). */
  members: MemberRow[] | null;
  membersTotal: number | null;
  accounts: AccountRow[] | null;
  usage: UsageRow[] | null;
  limits: { dailyLimit: number; dailyBudgetUsd: number; perMemberDaily: number };
}

export interface CountRow {
  label: string;
  count: number;
  /** Optional extra columns, e.g. won, errors, cost. */
  [k: string]: string | number;
}

export interface Kpi {
  id: string;
  label: string;
  value: number;
  format: "int" | "pct" | "usd";
  /** Same metric over the previous equal-length window (absent for "All time"). */
  previous?: number;
  hint: string;
}

const inWindow = (iso: string, from: Date | null, to?: Date | null) => {
  const t = new Date(iso).getTime();
  return (!from || t >= from.getTime()) && (!to || t < to.getTime());
};

/** Count by label, biggest first; the long tail folds into "Other". */
export function countBy<T>(items: T[], key: (x: T) => string | null | undefined, { top = 8, extra }: { top?: number; extra?: (rows: T[]) => Record<string, number> } = {}): CountRow[] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = (key(it) ?? "").toString().trim() || "Not given";
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  const rows = [...groups.entries()]
    .map(([label, rs]) => ({ label, count: rs.length, ...(extra ? extra(rs) : {}) }) as CountRow)
    .sort((a, b) => b.count - a.count || Number(a.label === "Not given") - Number(b.label === "Not given") || a.label.localeCompare(b.label));
  if (rows.length <= top) return rows;
  const head = rows.slice(0, top - 1);
  const tail = rows.slice(top - 1);
  const other: CountRow = { label: "Other", count: tail.reduce((n, r) => n + r.count, 0) };
  for (const r of tail) for (const [k, v] of Object.entries(r)) if (k !== "label" && k !== "count" && typeof v === "number") other[k] = ((other[k] as number) ?? 0) + v;
  return [...head, other];
}

const pct = (n: number, d: number) => (d > 0 ? n / d : 0);
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);

/** Pipeline progress for a set of leads (spam excluded from the base). */
export function pipelineRates(leads: Pick<AdminLead, "status">[]) {
  const valid = leads.filter((l) => l.status !== "spam");
  const reached = (...st: string[]) => valid.filter((l) => st.includes(l.status)).length;
  return {
    total: valid.length,
    contacted: pct(reached("contacted", "qualified", "won", "lost", "closed"), valid.length),
    qualified: pct(reached("qualified", "won"), valid.length),
    won: reached("won"),
    winRate: pct(reached("won"), valid.length),
  };
}

type Bucket = { start: string; label: string; enquiry: number; lara_ai_signup: number; newsletter: number };

/** Time buckets for the trend chart: daily up to 31 days, weekly up to ~6 months, then monthly. */
export function trendBuckets(range: RangeKey, now: Date, leads: AdminLead[]) {
  const days = RANGES[range].days;
  const earliest = leads.length ? Math.min(...leads.map((l) => new Date(l.createdAt).getTime())) : now.getTime();
  const spanDays = days ?? Math.max(1, Math.ceil((now.getTime() - earliest) / DAY));
  const unit: "day" | "week" | "month" = spanDays <= 31 ? "day" : spanDays <= 190 ? "week" : "month";

  const keyOf = (iso: string | number) => {
    const d = istDay(iso);
    if (unit === "day") return d;
    if (unit === "month") return d.slice(0, 7);
    const dt = new Date(`${d}T00:00:00Z`);
    const monday = new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * DAY);
    return monday.toISOString().slice(0, 10);
  };
  const labelOf = (k: string) => {
    if (unit === "month") return new Date(`${k}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
    return new Date(`${k}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  };

  // Every bucket in the window, including empty ones, oldest first.
  const keys: string[] = [];
  const startT = days ? now.getTime() - (days - 1) * DAY : earliest;
  for (let t = startT; t <= now.getTime() + 1; t += DAY) {
    const k = keyOf(t);
    if (keys[keys.length - 1] !== k && !keys.includes(k)) keys.push(k);
  }
  const map = new Map<string, Bucket>(keys.map((k) => [k, { start: k, label: labelOf(k), enquiry: 0, lara_ai_signup: 0, newsletter: 0 }]));
  for (const l of leads) {
    const b = map.get(keyOf(l.createdAt));
    if (b) b[kindOf(l.type)] += 1;
  }
  return { unit, buckets: [...map.values()] };
}

/** Daily series for usage (generations and estimated cost), oldest first. */
function dailySeries(range: RangeKey, now: Date, usage: UsageRow[]) {
  const days = RANGES[range].days ?? Math.min(90, Math.max(1, Math.ceil((now.getTime() - Math.min(now.getTime(), ...usage.map((u) => new Date(u.createdAt).getTime()))) / DAY) + 1));
  const out: { day: string; label: string; generations: number; costUsd: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = istDay(now.getTime() - i * DAY);
    out.push({ day, label: new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }), generations: 0, costUsd: 0 });
  }
  const idx = new Map(out.map((d, i) => [d.day, i]));
  for (const u of usage) {
    const i = idx.get(istDay(u.createdAt));
    if (i !== undefined) {
      out[i]!.generations += 1;
      out[i]!.costUsd += u.costUsd;
    }
  }
  return out;
}

export function buildInsights(input: InsightsInput) {
  const { now, range } = input;
  const { from, prevFrom } = windowFor(range, now);
  const cur = input.leads.filter((l) => inWindow(l.createdAt, from));
  const prev = from ? input.leads.filter((l) => inWindow(l.createdAt, prevFrom, from)) : null;
  const ofKind = (ls: AdminLead[], k: LeadKind) => ls.filter((l) => kindOf(l.type) === k);

  const enquiries = ofKind(cur, "enquiry");
  const signupLeads = ofKind(cur, "lara_ai_signup");
  const rates = pipelineRates(enquiries);
  const prevRates = prev ? pipelineRates(ofKind(prev, "enquiry")) : null;

  // LARA AI
  const members = input.members?.filter((m) => inWindow(m.createdAt, from)) ?? null;
  const prevMembers = input.members && from ? input.members.filter((m) => inWindow(m.createdAt, prevFrom, from)) : null;
  const usage = input.usage?.filter((u) => inWindow(u.createdAt, from)) ?? null;
  const prevUsage = input.usage && from ? input.usage.filter((u) => inWindow(u.createdAt, prevFrom, from)) : null;
  const okUsage = usage?.filter((u) => u.status === "ok") ?? [];
  const activeMembers = new Set(okUsage.map((u) => u.userId).filter(Boolean)).size;
  const costUsd = usage ? sum(usage, (u) => u.costUsd) : 0;
  const today = istDay(now);
  const todayUsage = input.usage?.filter((u) => istDay(u.createdAt) === today) ?? [];

  const withWon = (rs: AdminLead[]) => ({ won: rs.filter((l) => l.status === "won").length });
  const attr = (l: AdminLead) => cleanAttribution(l.details?.attribution);
  const nonNewsletter = cur.filter((l) => kindOf(l.type) !== "newsletter");

  const kpis: Kpi[] = [
    { id: "enquiries", label: "Enquiries", value: enquiries.length, format: "int", previous: prev ? ofKind(prev, "enquiry").length : undefined, hint: "Contact form, roadmap requests and assistant enquiries" },
    { id: "qualified", label: "Qualified rate", value: rates.qualified, format: "pct", previous: prevRates?.qualified, hint: "Share of enquiries marked qualified or won (spam excluded)" },
    { id: "won", label: "Won", value: rates.won, format: "int", previous: prevRates?.won, hint: "Enquiries marked won" },
    { id: "signups", label: "LARA AI sign-ups", value: members ? members.length : signupLeads.length, format: "int", previous: prevMembers ? prevMembers.length : prev ? ofKind(prev, "lara_ai_signup").length : undefined, hint: "New members who completed sign-up" },
    { id: "generations", label: "AI generations", value: okUsage.length, format: "int", previous: prevUsage ? prevUsage.filter((u) => u.status === "ok").length : undefined, hint: "Successful LARA AI results" },
    { id: "cost", label: "Est. AI cost", value: costUsd, format: "usd", previous: prevUsage ? sum(prevUsage, (u) => u.costUsd) : undefined, hint: "At Gemini paid-tier prices; ₹0 while you stay on the free tier" },
  ];

  const channelOrder: Channel[] = ["Google Ads", "Organic search", "AI assistants", "Social", "Referral", "Email", "Paid (other)", "Campaign (other)", "Direct", "Unknown"];
  const channels = countBy(nonNewsletter, (l) => classifyChannel(attr(l)), {
    top: 20,
    extra: (rs) => ({ enquiries: ofKind(rs, "enquiry").length, signups: ofKind(rs, "lara_ai_signup").length, ...withWon(rs) }),
  }).sort((a, b) => channelOrder.indexOf(a.label as Channel) - channelOrder.indexOf(b.label as Channel));

  const googleAds = nonNewsletter.filter((l) => classifyChannel(attr(l)) === "Google Ads");

  return {
    range: { key: range, label: RANGES[range].label, from: from?.toISOString() ?? null, to: now.toISOString() },
    kpis,
    trend: trendBuckets(range, now, cur),
    pipeline: {
      rows: (["new", "contacted", "qualified", "won", "lost", "spam"] as const).map((status) => ({
        status,
        enquiries: enquiries.filter((l) => l.status === status || (status === "lost" && l.status === "closed")).length,
        signups: signupLeads.filter((l) => l.status === status || (status === "lost" && l.status === "closed")).length,
      })),
      rates,
    },
    breakdowns: [
      { title: "Service of interest", rows: countBy(enquiries, (l) => l.service, { extra: withWon }) },
      { title: "Industry", rows: countBy(enquiries, (l) => l.industry, { extra: withWon }) },
      { title: "Budget", rows: countBy(enquiries, (l) => l.budget, { extra: withWon }) },
      { title: "Country", rows: countBy(enquiries, (l) => l.country, { extra: withWon }) },
    ],
    acquisition: {
      channels,
      campaigns: countBy(
        nonNewsletter.filter((l) => attr(l)?.utmCampaign),
        (l) => attr(l)?.utmCampaign,
        { extra: withWon },
      ),
      keywords: countBy(
        nonNewsletter.filter((l) => attr(l)?.utmTerm),
        (l) => attr(l)?.utmTerm,
        { extra: withWon },
      ),
      landingPages: countBy(nonNewsletter, (l) => attr(l)?.landingPage, { extra: withWon }),
      referrers: countBy(
        nonNewsletter.filter((l) => referrerHost(attr(l))),
        (l) => referrerHost(attr(l)),
        { extra: withWon },
      ),
      googleAds: { leads: googleAds.length, won: googleAds.filter((l) => l.status === "won").length, withClickId: googleAds.filter((l) => attr(l)?.gclid || attr(l)?.gbraid || attr(l)?.wbraid).length },
    },
    laraAi: {
      available: input.members !== null || input.usage !== null,
      membersTotal: input.membersTotal,
      signups: members?.length ?? signupLeads.length,
      byMethod: members ? countBy(members, (m) => (m.signupMethod === "google" ? "Google" : "Email & password")) : [],
      newsletterRate: members && members.length ? pct(members.filter((m) => m.newsletter).length, members.length) : 0,
      // One cohort followed through: accounts created in this period, and how far each got.
      funnel: input.accounts
        ? (() => {
            const cohort = input.accounts.filter((a) => !a.staffOnly && inWindow(a.createdAt, from));
            const withProfile = new Set((input.members ?? []).map((m) => m.id));
            const usedTool = new Set((input.usage ?? []).filter((u) => u.status === "ok").map((u) => u.userId));
            return [
              { label: "Accounts created", count: cohort.length },
              { label: "Email confirmed / Google", count: cohort.filter((a) => a.confirmed).length },
              { label: "Profile completed", count: cohort.filter((a) => withProfile.has(a.id)).length },
              { label: "Used a tool", count: cohort.filter((a) => usedTool.has(a.id)).length },
            ];
          })()
        : null,
      activeMembers,
      generations: okUsage.length,
      errorRate: usage && usage.length ? pct(usage.filter((u) => u.status !== "ok").length, usage.length) : 0,
      byTool: usage
        ? countBy(usage, (u) => u.tool, {
            top: 10,
            extra: (rs) => ({ ok: rs.filter((u) => u.status === "ok").length, errors: rs.filter((u) => u.status !== "ok").length }),
          })
        : [],
      byOutcome: usage ? countBy(usage, (u) => u.status, { top: 10 }) : [],
      daily: usage ? dailySeries(range, now, usage) : [],
    },
    ai: {
      available: input.usage !== null,
      costUsd,
      inputTokens: usage ? sum(usage, (u) => u.inputTokens) : 0,
      outputTokens: usage ? sum(usage, (u) => u.outputTokens) : 0,
      costPerGeneration: okUsage.length ? costUsd / okUsage.length : 0,
      byTool: usage ? countBy(usage, (u) => u.tool, { top: 10, extra: (rs) => ({ costUsd: sum(rs, (u) => u.costUsd) }) }) : [],
      today: { generations: todayUsage.length, costUsd: sum(todayUsage, (u) => u.costUsd) },
      limits: input.limits,
    },
  };
}

export type Insights = ReturnType<typeof buildInsights>;
