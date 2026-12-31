import { describe, expect, it, vi } from "vitest";
import { filterMembers, loadMembers, membersToCsv, mergeMembers, type ProfileRecord } from "@/lib/server/members";
import type { AdminLead } from "@/lib/server/leads-store";

const profile = (over: Partial<ProfileRecord> = {}): ProfileRecord => ({
  id: "u1",
  email: "priya@example.com",
  full_name: "Priya Sharma",
  business_name: "Sharma Bakes",
  phone: "+91 98765 43210",
  newsletter: true,
  signup_method: "email",
  created_at: "2026-11-10T10:00:00Z",
  ...over,
});
const signupLead = (email: string, over: Partial<AdminLead> = {}): AdminLead => ({
  id: "00000000-0000-0000-0000-000000000001",
  createdAt: "2026-11-10T10:00:05Z",
  type: "lara_ai_signup",
  name: null,
  email,
  company: null,
  phone: null,
  country: null,
  industry: null,
  service: null,
  budget: null,
  message: null,
  status: "contacted",
  details: { attribution: { gclid: "Cj0abc", utmCampaign: "brand" } },
  ...over,
});

describe("member directory", () => {
  const profiles = [
    profile(),
    profile({ id: "u2", email: "ravi@example.com", full_name: "Ravi K", business_name: null, phone: null, newsletter: false, signup_method: "google", created_at: "2026-11-11T09:00:00Z" }),
  ];
  const accounts = [
    { id: "u1", email: "priya@example.com", provider: "email", createdAt: "2026-11-10T09:59:00Z", confirmed: true, lastSignInAt: "2026-11-12T08:00:00Z" },
    { id: "u2", email: "ravi@example.com", provider: "google", createdAt: "2026-11-11T08:59:00Z", confirmed: true, lastSignInAt: null },
    { id: "u3", email: "pending@example.com", provider: "email", createdAt: "2026-11-12T07:00:00Z", confirmed: false, lastSignInAt: null },
  ];
  const usage = [
    { user_id: "u1", tool: "seo-generator", created_at: "2026-11-11T10:00:00Z" },
    { user_id: "u1", tool: "seo-generator", created_at: "2026-11-12T10:00:00Z" },
    { user_id: "u1", tool: "bio-generator", created_at: "2026-11-11T11:00:00Z" },
    { user_id: null, tool: "bio-generator", created_at: "2026-11-11T11:00:00Z" },
  ];

  it("joins profile, account, usage and sign-up lead into one row per member, newest first", () => {
    const { members, incomplete } = mergeMembers(profiles, accounts, usage, [signupLead("PRIYA@example.com")]);
    expect(members.map((m) => m.email)).toEqual(["ravi@example.com", "priya@example.com"]);
    const priya = members[1]!;
    expect(priya).toMatchObject({
      name: "Priya Sharma",
      business: "Sharma Bakes",
      phone: "+91 98765 43210",
      newsletter: true,
      method: "Email",
      lastSignInAt: "2026-11-12T08:00:00Z",
      results: 3,
      lastUsedAt: "2026-11-12T10:00:00Z",
      favouriteTool: "seo-generator",
      stage: "contacted",
      channel: "Google Ads",
      campaign: "brand",
    });
    expect(members[0]).toMatchObject({ method: "Google", results: 0, favouriteTool: null, stage: null, channel: "Unknown" });
    expect(incomplete).toEqual([{ email: "pending@example.com", method: "Email", createdAt: "2026-11-12T07:00:00Z", confirmed: false }]);
  });

  it("works without accounts or usage data", () => {
    const { members, incomplete } = mergeMembers(profiles, null, null, []);
    expect(members[1]).toMatchObject({ results: 0, lastSignInAt: null });
    expect(incomplete).toEqual([]);
  });

  it("searches name, email, business and phone, and filters", () => {
    const { members } = mergeMembers(profiles, accounts, usage, []);
    expect(filterMembers(members, { q: "bakes" }).map((m) => m.name)).toEqual(["Priya Sharma"]);
    expect(filterMembers(members, { q: "RAVI" }).map((m) => m.name)).toEqual(["Ravi K"]);
    expect(filterMembers(members, { q: "98765" })).toHaveLength(1);
    expect(filterMembers(members, { filter: "newsletter" }).map((m) => m.name)).toEqual(["Priya Sharma"]);
    expect(filterMembers(members, { filter: "phone" })).toHaveLength(1);
    expect(filterMembers(members, { filter: "active" }).map((m) => m.name)).toEqual(["Priya Sharma"]);
    expect(filterMembers(members, { filter: "google" }).map((m) => m.name)).toEqual(["Ravi K"]);
  });

  it("exports CSV with the newsletter consent flag and neutralised formulas", () => {
    const { members } = mergeMembers([profile({ full_name: "=HYPERLINK(1)" })], null, null, []);
    const [header, row] = membersToCsv(members).split("\n");
    expect(header).toBe("joined_at,name,email,phone,business,signup_method,newsletter_opt_in,last_sign_in,ai_results,last_used,favourite_tool,lead_stage,first_channel,campaign");
    expect(row).toContain(`"'=HYPERLINK(1)"`);
    expect(row).toContain(`"yes"`);
  });

  it("loads with the service key and explains what's missing", async () => {
    const none = await loadMembers({ env: {} });
    expect(none.notes.join(" ")).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    const f = vi.fn(async () => new Response(JSON.stringify({ code: "PGRST205" }), { status: 404 }));
    vi.stubGlobal("fetch", f); // the leads loader uses the global fetch — keep the test offline
    try {
      const missing = await loadMembers({ env: { SUPABASE_URL: "https://proj.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", NODE_ENV: "production" }, fetchImpl: f as unknown as typeof fetch });
      expect(missing.notes.join(" ")).toMatch(/0002_lara_ai_profiles\.sql/);
      expect(missing.members).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("doesn't list staff-only logins as unfinished AI Lab sign-ups", () => {
    const staff = { id: "s1", email: "staff@example.test", provider: "email", createdAt: "2026-12-01T00:00:00Z", confirmed: true, lastSignInAt: null };
    expect(mergeMembers([], [staff], null, []).incomplete).toHaveLength(1);
    expect(mergeMembers([], [{ ...staff, staffOnly: true }], null, []).incomplete).toEqual([]);
  });
});
