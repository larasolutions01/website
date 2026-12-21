import { describe, expect, it, vi } from "vitest";
import { classifyChannel, cleanAttribution } from "@/lib/attribution";
import { parseAttribution } from "@/lib/analytics";
import { buildInsights, countBy, istDay, pipelineRates, trendBuckets, type InsightsInput } from "@/lib/server/insights/compute";
import { loadInsights } from "@/lib/server/insights/data";
import { estimateCostUsd, recordUsage } from "@/lib/server/usage";
import { leadsToCsv, type AdminLead } from "@/lib/server/leads-store";

const NOW = new Date("2026-11-12T06:30:00Z"); // 12:00 IST
const daysAgo = (n: number, h = 0) => new Date(NOW.getTime() - n * 86400000 - h * 3600000).toISOString();

let seq = 0;
const lead = (over: Partial<AdminLead> = {}): AdminLead => ({
  id: `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`,
  createdAt: daysAgo(1),
  type: "contact",
  name: "Test",
  email: "t@example.com",
  company: null,
  phone: null,
  country: null,
  industry: null,
  service: null,
  budget: null,
  message: null,
  status: "new",
  details: null,
  ...over,
});
const withAttr = (attribution: Record<string, string>, over: Partial<AdminLead> = {}) => lead({ details: { attribution }, ...over });

describe("visit source (attribution)", () => {
  it("captures UTM tags, the keyword and Google Ads click IDs from the landing URL", () => {
    const a = parseAttribution({
      search: "?utm_source=google&utm_medium=cpc&utm_campaign=123&utm_term=ai%20consulting&gclid=Cj0KCQabc",
      referrer: "https://www.google.com/",
      origin: "https://larasolutions.co.in",
      pathname: "/solutions/ai-automation",
    });
    expect(a).toEqual({
      landingPage: "/solutions/ai-automation",
      referrer: "https://www.google.com/",
      utmSource: "google",
      utmMedium: "cpc",
      utmCampaign: "123",
      utmTerm: "ai consulting",
      gclid: "Cj0KCQabc",
    });
    // Our own pages are not a "referrer".
    expect(parseAttribution({ search: "", referrer: "https://larasolutions.co.in/about", origin: "https://larasolutions.co.in", pathname: "/" }).referrer).toBeUndefined();
  });

  it("puts each lead in one marketing channel", () => {
    expect(classifyChannel({ gclid: "x" })).toBe("Google Ads");
    expect(classifyChannel({ utmSource: "google", utmMedium: "cpc" })).toBe("Google Ads");
    expect(classifyChannel({ utmSource: "facebook", utmMedium: "paid_social" })).toBe("Paid (other)");
    expect(classifyChannel({ aiSource: "ChatGPT", referrer: "https://chatgpt.com/" })).toBe("AI assistants");
    expect(classifyChannel({ referrer: "https://www.google.co.in/" })).toBe("Organic search");
    expect(classifyChannel({ referrer: "https://www.linkedin.com/feed/" })).toBe("Social");
    expect(classifyChannel({ referrer: "https://t.co/abc" })).toBe("Social");
    expect(classifyChannel({ utmMedium: "email" })).toBe("Email");
    expect(classifyChannel({ referrer: "https://partner.example.org/blog" })).toBe("Referral");
    expect(classifyChannel({ landingPage: "/" })).toBe("Direct");
    expect(classifyChannel(undefined)).toBe("Unknown");
  });

  it("keeps only known, non-empty, size-limited fields", () => {
    expect(cleanAttribution({ utmSource: "google", evil: "x", utmTerm: "" })).toEqual({ utmSource: "google" });
    expect(cleanAttribution({ gclid: "x".repeat(500) })).toBeUndefined();
    expect(cleanAttribution("nope")).toBeUndefined();
  });
});

describe("insight calculations", () => {
  it("counts days in India time", () => {
    expect(istDay("2026-11-11T19:00:00Z")).toBe("2026-11-12"); // 00:30 IST
  });

  it("folds the long tail into Other", () => {
    const rows = countBy(["a", "a", "b", "c", "d", null], (x) => x, { top: 3 });
    expect(rows).toEqual([
      { label: "a", count: 2 },
      { label: "b", count: 1 },
      { label: "Other", count: 3 }, // c, d and "Not given" (which sorts last on ties)
    ]);
  });

  it("measures the pipeline with spam left out", () => {
    const r = pipelineRates([{ status: "new" }, { status: "contacted" }, { status: "qualified" }, { status: "won" }, { status: "spam" }]);
    expect(r.total).toBe(4);
    expect(r.contacted).toBe(0.75);
    expect(r.qualified).toBe(0.5);
    expect(r.won).toBe(1);
    expect(r.winRate).toBe(0.25);
  });

  it("makes one bucket per day for short ranges and fills empty days", () => {
    const t = trendBuckets("7d", NOW, [lead({ createdAt: daysAgo(0) }), lead({ createdAt: daysAgo(2), type: "newsletter" })]);
    expect(t.unit).toBe("day");
    expect(t.buckets).toHaveLength(7);
    expect(t.buckets.at(-1)).toMatchObject({ enquiry: 1 });
    expect(t.buckets.reduce((n, b) => n + b.newsletter, 0)).toBe(1);
    expect(trendBuckets("90d", NOW, []).unit).toBe("week");
  });

  it("builds the dashboard: KPIs vs the previous period, channels, Google Ads, LARA AI and cost", () => {
    const input: InsightsInput = {
      now: NOW,
      range: "30d",
      leads: [
        withAttr({ gclid: "g1", utmCampaign: "brand", utmTerm: "ai consultants thane", landingPage: "/" }, { status: "won", service: "AI & Automation" }),
        withAttr({ referrer: "https://www.google.com/" }, { status: "qualified", type: "roadmap", service: "AI & Automation" }),
        lead({ status: "spam" }),
        lead({ type: "newsletter" }),
        withAttr({ referrer: "https://www.linkedin.com/" }, { type: "lara_ai_signup" }),
        lead({ createdAt: daysAgo(40) }), // previous period
      ],
      members: [
        { id: "u1", createdAt: daysAgo(1), signupMethod: "email", newsletter: true },
        { id: "u2", createdAt: daysAgo(2), signupMethod: "google", newsletter: false },
        { id: "u9", createdAt: daysAgo(45), signupMethod: "email", newsletter: false },
      ],
      membersTotal: 3,
      accounts: [
        { id: "u1", createdAt: daysAgo(1), confirmed: true, lastSignInAt: daysAgo(0) },
        { id: "u2", createdAt: daysAgo(2), confirmed: true, lastSignInAt: null },
        { id: "u3", createdAt: daysAgo(3), confirmed: false, lastSignInAt: null },
        { id: "u9", createdAt: daysAgo(45), confirmed: true, lastSignInAt: null }, // older cohort: not in this period's funnel
      ],
      usage: [
        { createdAt: daysAgo(0), userId: "u1", tool: "bio-generator", status: "ok", inputTokens: 400, outputTokens: 500, costUsd: 0.00137 },
        { createdAt: daysAgo(1), userId: "u1", tool: "seo-generator", status: "ok", inputTokens: 400, outputTokens: 500, costUsd: 0.00137 },
        { createdAt: daysAgo(1), userId: "u2", tool: "seo-generator", status: "timeout", inputTokens: 0, outputTokens: 0, costUsd: 0 },
        { createdAt: daysAgo(35), userId: "u9", tool: "bio-generator", status: "ok", inputTokens: 1, outputTokens: 1, costUsd: 0.000003 },
      ],
      limits: { dailyLimit: 300, dailyBudgetUsd: 1, perMemberDaily: 30 },
    };
    const d = buildInsights(input);
    const k = Object.fromEntries(d.kpis.map((x) => [x.id, x]));
    expect(k.enquiries).toMatchObject({ value: 3, previous: 1 });
    expect(k.won).toMatchObject({ value: 1 });
    expect(k.qualified!.value).toBeCloseTo(1); // 2 of 2 non-spam enquiries are qualified or won
    expect(k.signups).toMatchObject({ value: 2, previous: 1 });
    expect(k.generations).toMatchObject({ value: 2, previous: 1 });
    expect(k.cost!.value).toBeCloseTo(0.00274);

    const ch = Object.fromEntries(d.acquisition.channels.map((c) => [c.label, c]));
    expect(ch["Google Ads"]).toMatchObject({ count: 1, enquiries: 1, won: 1 });
    expect(ch["Organic search"]).toMatchObject({ count: 1 });
    expect(ch["Social"]).toMatchObject({ count: 1, signups: 1 });
    expect(d.acquisition.googleAds).toEqual({ leads: 1, won: 1, withClickId: 1 });
    expect(d.acquisition.keywords[0]).toMatchObject({ label: "ai consultants thane", count: 1, won: 1 });
    expect(d.breakdowns[0]!.rows[0]).toMatchObject({ label: "AI & Automation", count: 2, won: 1 });

    expect(d.laraAi.funnel!.map((f) => f.count)).toEqual([3, 2, 2, 1]);
    expect(d.laraAi.activeMembers).toBe(1);
    expect(d.laraAi.errorRate).toBeCloseTo(1 / 3);
    expect(d.laraAi.byMethod.map((r) => r.label).sort()).toEqual(["Email & password", "Google"]);
    expect(d.ai.today.generations).toBe(1);
    expect(d.ai.byTool.find((t) => t.label === "seo-generator")).toMatchObject({ count: 2 });
  });

  it("says when LARA AI data isn't available instead of showing zeros as facts", () => {
    const d = buildInsights({ now: NOW, range: "7d", leads: [], members: null, membersTotal: null, accounts: null, usage: null, limits: { dailyLimit: 300, dailyBudgetUsd: 1, perMemberDaily: 30 } });
    expect(d.laraAi.available).toBe(false);
    expect(d.ai.available).toBe(false);
    expect(d.laraAi.funnel).toBeNull();
  });
});

describe("usage records", () => {
  const env = { SUPABASE_URL: "https://proj.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key" };

  it("saves tool, outcome, tokens and estimated cost with the service key — never any text", async () => {
    const f = vi.fn(async () => new Response(null, { status: 201 }));
    const ok = await recordUsage({ userId: "u1", tool: "bio-generator", status: "ok", usage: { inputTokens: 400, outputTokens: 600 }, model: "gemini-3.5-flash-lite" }, { env, fetchImpl: f as unknown as typeof fetch });
    expect(ok).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://proj.supabase.co/rest/v1/lara_ai_usage");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer service-key");
    expect(JSON.parse(String(init.body))).toEqual({
      user_id: "u1",
      tool: "bio-generator",
      status: "ok",
      input_tokens: 400,
      output_tokens: 600,
      cost_usd: Number(estimateCostUsd({ inputTokens: 400, outputTokens: 600 }).toFixed(6)),
      model: "gemini-3.5-flash-lite",
    });
  });

  it("is skipped without service access and never throws", async () => {
    const f = vi.fn();
    expect(await recordUsage({ userId: null, tool: "x", status: "ok" }, { env: {}, fetchImpl: f as unknown as typeof fetch })).toBe(false);
    expect(f).not.toHaveBeenCalled();
    const boom = vi.fn(async () => Promise.reject(new TypeError("fetch failed")));
    expect(await recordUsage({ userId: null, tool: "x", status: "ok" }, { env, fetchImpl: boom as unknown as typeof fetch })).toBe(false);
  });
});

describe("lead CSV export", () => {
  it("adds source columns, including the Google Ads click ID", () => {
    const csv = leadsToCsv([withAttr({ gclid: "Cj0abc", utmCampaign: "brand", utmTerm: "ai agency", landingPage: "/" }, { status: "won" })]);
    const [header, row] = csv.split("\n");
    expect(header).toContain('channel,campaign,keyword,landingPage,referrer,gclid');
    expect(row).toContain('"Google Ads","brand","ai agency","/","","Cj0abc"');
  });
});

describe("loading insights from Supabase", () => {
  it("reads leads, members, accounts and usage with the service key and reports nothing missing", async () => {
    const env = { SUPABASE_URL: "https://proj.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", NODE_ENV: "production" };
    const seen: string[] = [];
    const json = (b: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json", ...headers } });
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      seen.push(u.replace("https://proj.supabase.co", "").split("?")[0]!);
      if (u.includes("/rest/v1/leads")) return json([{ id: "00000000-0000-0000-0000-000000000001", created_at: daysAgo(1), type: "contact", email: "a@b.co", status: "won", details: { attribution: { gclid: "g" } } }]);
      if (u.includes("/rest/v1/lara_ai_profiles?select=id")) return json([{ id: "x" }], { "content-range": "0-0/7" });
      if (u.includes("/rest/v1/lara_ai_profiles")) return json([{ id: "u1", created_at: daysAgo(1), signup_method: "email", newsletter: true }]);
      if (u.includes("/auth/v1/admin/users")) return json({ users: [{ id: "u1", created_at: daysAgo(1), email_confirmed_at: daysAgo(1), last_sign_in_at: null }] });
      if (u.includes("/rest/v1/lara_ai_usage")) return json([{ created_at: daysAgo(0), user_id: "u1", tool: "bio-generator", status: "ok", input_tokens: 10, output_tokens: 20, cost_usd: "0.000053" }]);
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", f);
    try {
      const { insights, notes } = await loadInsights("30d", NOW, { env, fetchImpl: f as unknown as typeof fetch });
      expect(notes).toEqual([]);
      expect(seen).toEqual(expect.arrayContaining(["/rest/v1/leads", "/rest/v1/lara_ai_profiles", "/auth/v1/admin/users", "/rest/v1/lara_ai_usage"]));
      expect(insights.acquisition.googleAds.won).toBe(1);
      expect(insights.laraAi.membersTotal).toBe(7);
      expect(insights.ai.costUsd).toBeCloseTo(0.000053);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("explains what to set up when tables or keys are missing", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ code: "PGRST205" }), { status: 404 }));
    vi.stubGlobal("fetch", f); // the leads loader uses the global fetch — keep the test offline
    try {
      const { notes } = await loadInsights("7d", NOW, { env: { SUPABASE_URL: "https://proj.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", NODE_ENV: "production" }, fetchImpl: f as unknown as typeof fetch });
      expect(notes.join(" ")).toMatch(/0001_leads\.sql/);
      expect(notes.join(" ")).toMatch(/0002_lara_ai_profiles\.sql/);
      expect(notes.join(" ")).toMatch(/0003_insights\.sql/);
    } finally {
      vi.unstubAllGlobals();
    }
    const none = await loadInsights("7d", NOW, { env: { NODE_ENV: "production" } });
    expect(none.notes.join(" ")).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});
