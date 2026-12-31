import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Sign-up leads go through the normal lead pipeline; capture them instead of writing files.
const deliverLead = vi.fn(async (_lead: unknown) => ({ ok: true, id: "lead-1", delivered: ["email"], failed: [], configured: ["email"] }));
vi.mock("@/lib/server/leads", () => ({ deliverLead: (lead: unknown) => deliverLead(lead) }));

import { authCallbackUrl, safeNext } from "@/lib/lara-ai/config";
import { fieldErrorsOf, profileFromMetadata, profileSchema } from "@/lib/lara-ai/profile";
import { bearerToken, getUserFromToken, PROFILES_TABLE } from "@/lib/lara-ai/server/supabase";
import { GET as getProfile, PUT as putProfile } from "@/app/api/lara-ai/profile/route";
import { DELETE as deleteAccount } from "@/app/api/lara-ai/account/route";

const SUPA = "https://proj.supabase.co";
const KEY = "sb_publishable_test";
const TOKEN = "test-access-token-for-member-1";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("safe redirects after sign-in", () => {
  it("only allows paths inside LARA AI", () => {
    for (const ok of ["/ai-lab", "/ai-lab/bio-generator", "/ai-lab/account", "/ai-lab?mode=sign-in", "/ai-lab/reset-password"]) expect(safeNext(ok)).toBe(ok);
    for (const bad of [null, undefined, "", "/", "/admin", "//evil.com", "https://evil.com/ai-lab", "/ai-lab.evil.com", "/ai-labx", "/ai-lab\\@evil.com", "/ai-lab\r\nSet-Cookie:x"])
      expect(safeNext(bad as string)).toBe("/ai-lab");
  });

  it("builds the callback URL with the destination encoded", () => {
    expect(authCallbackUrl("https://larasolutions.co.in", "/ai-lab/seo-generator")).toBe("https://larasolutions.co.in/ai-lab/auth/callback?next=%2Fai-lab%2Fseo-generator");
    expect(authCallbackUrl("https://larasolutions.co.in", "https://evil.com")).toBe("https://larasolutions.co.in/ai-lab/auth/callback?next=%2Fai-lab");
  });
});

describe("sign-up details", () => {
  const valid = { fullName: "  Priya Sharma ", businessName: "Sharma Bakes", phone: "+91 98765 43210", newsletter: true, acceptTerms: true };

  it("accepts and trims valid details; business and phone are optional", () => {
    expect(profileSchema.parse(valid)).toEqual({ ...valid, fullName: "Priya Sharma" });
    expect(profileSchema.parse({ fullName: "Ravi K", acceptTerms: true })).toEqual({ fullName: "Ravi K", businessName: "", phone: "", newsletter: false, acceptTerms: true });
  });

  it("explains what's wrong", () => {
    const r = profileSchema.safeParse({ fullName: "A", phone: "call me", acceptTerms: false });
    expect(r.success).toBe(false);
    const errs = fieldErrorsOf(r.error!);
    expect(errs.fullName).toMatch(/full name/i);
    expect(errs.phone).toMatch(/valid phone/i);
    expect(errs.acceptTerms).toMatch(/terms/i);
    expect(profileSchema.safeParse({ ...valid, phone: "12345" }).success).toBe(false); // too few digits
    expect(profileSchema.safeParse({ ...valid, email: "someone@else.com" }).success).toBe(false); // email comes from the account only
  });

  it("recovers the sign-up form from account metadata, and nothing else", () => {
    expect(profileFromMetadata({ full_name: "Priya", business_name: "Bakes", phone: "+91 98765 43210", newsletter: true, accept_terms: true, lara_signup_form: true })).toEqual({
      fullName: "Priya",
      businessName: "Bakes",
      phone: "+91 98765 43210",
      newsletter: true,
      acceptTerms: true,
    });
    expect(profileFromMetadata({ name: "From Google" })).toBeNull(); // Google sign-ups answer the profile step instead
    expect(profileFromMetadata({ full_name: "X", lara_signup_form: true })).toBeNull(); // terms not accepted
    expect(profileFromMetadata(undefined)).toBeNull();
  });
});

describe("member token checks", () => {
  it("reads only well-formed Bearer tokens", () => {
    expect(bearerToken(new Headers({ authorization: `Bearer ${TOKEN}` }))).toBe(TOKEN);
    expect(bearerToken(new Headers({ authorization: "Bearer short" }))).toBeNull();
    expect(bearerToken(new Headers({ authorization: `Basic ${TOKEN}` }))).toBeNull();
    expect(bearerToken(new Headers())).toBeNull();
  });

  it("asks Supabase Auth who the token belongs to", async () => {
    const f = vi.fn(async () => json({ id: "u1", email: "u1@example.com", app_metadata: { provider: "google" }, user_metadata: { name: "U One" } }));
    const user = await getUserFromToken(TOKEN, { env: { NEXT_PUBLIC_SUPABASE_URL: `${SUPA}/`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }, fetchImpl: f as unknown as typeof fetch });
    expect(user).toEqual({ id: "u1", email: "u1@example.com", provider: "google", metadata: { name: "U One" } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${SUPA}/auth/v1/user`);
    expect(init.headers).toMatchObject({ apikey: KEY, Authorization: `Bearer ${TOKEN}` });
    const expired = vi.fn(async () => json({ msg: "JWT expired" }, 401));
    expect(await getUserFromToken(TOKEN, { env: { NEXT_PUBLIC_SUPABASE_URL: SUPA, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }, fetchImpl: expired as unknown as typeof fetch })).toBeNull();
  });
});

describe("profile and account API", () => {
  const meta = { full_name: "Priya Sharma", business_name: "Sharma Bakes", phone: "", newsletter: false, accept_terms: true, lara_signup_form: true };
  let rows: Record<string, unknown>[];
  let restCalls: { method: string; url: string; headers: Headers; body?: Record<string, unknown> }[];

  /** A tiny stand-in for Supabase: Auth for one member, PostgREST for their profile row, and the admin API. */
  const supabase = (opts: { restStatus?: number; staff?: { email: string; role: string; factor_id: string }[] } = {}) =>
    vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      const u = String(url);
      const headers = new Headers(init.headers);
      if (u === `${SUPA}/auth/v1/user`) {
        return headers.get("authorization") === `Bearer ${TOKEN}`
          ? json({ id: "member-1", email: "priya@example.com", app_metadata: { provider: "email" }, user_metadata: meta })
          : json({ msg: "invalid JWT" }, 401);
      }
      if (u.startsWith(`${SUPA}/rest/v1/staff_members?`)) return json(opts.staff ?? []);
      if (u.startsWith(`${SUPA}/rest/v1/${PROFILES_TABLE}`) || u.startsWith(`${SUPA}/auth/v1/admin/users/`)) {
        const method = init.method ?? "GET";
        const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
        restCalls.push({ method, url: u, headers, body });
        if (opts.restStatus) return json({ message: "boom" }, opts.restStatus);
        if (method === "DELETE") return json({});
        if (method === "GET") return json(rows);
        const row = { created_at: "2026-11-12T10:00:00Z", signup_method: "email", ...(rows[0] ?? {}), ...body };
        rows = [row];
        return json([row], method === "POST" ? 201 : 200);
      }
      throw new Error(`Unexpected fetch ${u}`);
    });

  const call = (handler: (r: Request) => Promise<Response>, method: string, body?: unknown, token: string | null = TOKEN) =>
    handler(
      new Request("http://localhost/api/lara-ai/profile", {
        method,
        headers: { "content-type": "application/json", "x-forwarded-for": "5.6.7.8", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    rows = [];
    restCalls = [];
    deliverLead.mockClear();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPA);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", KEY);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("needs a signed-in member", async () => {
    vi.stubGlobal("fetch", supabase());
    expect((await call(getProfile, "GET", undefined, null)).status).toBe(401);
    expect((await call(putProfile, "PUT", { fullName: "X Y", acceptTerms: true }, "test-access-token-for-somebody-else")).status).toBe(401);
    expect((await call(deleteAccount, "DELETE", undefined, null)).status).toBe(401);
  });

  it("returns no profile yet, plus the sign-up form details to create it from", async () => {
    vi.stubGlobal("fetch", supabase());
    const res = await call(getProfile, "GET");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ email: "priya@example.com", provider: "email", profile: null, suggestedName: "Priya Sharma" });
    expect(body.prefill).toMatchObject({ fullName: "Priya Sharma", businessName: "Sharma Bakes", acceptTerms: true });
  });

  it("creates the profile with the member's own token (Row Level Security) and sends one sign-up lead", async () => {
    vi.stubGlobal("fetch", supabase());
    const res = await call(putProfile, "PUT", { fullName: "Priya Sharma", businessName: "Sharma Bakes", phone: "+91 98765 43210", newsletter: true, acceptTerms: true });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.created).toBe(true);
    expect(body.profile).toMatchObject({ email: "priya@example.com", fullName: "Priya Sharma", businessName: "Sharma Bakes", newsletter: true, signupMethod: "email" });

    const insert = restCalls.find((c) => c.method === "POST")!;
    expect(insert.headers.get("apikey")).toBe(KEY);
    expect(insert.headers.get("authorization")).toBe(`Bearer ${TOKEN}`); // never the service key
    expect(insert.body).toMatchObject({ id: "member-1", email: "priya@example.com", full_name: "Priya Sharma", phone: "+91 98765 43210", signup_method: "email" });
    expect(insert.body?.terms_accepted_at).toBeTruthy();

    expect(deliverLead).toHaveBeenCalledTimes(1);
    expect(deliverLead.mock.calls[0]![0]).toMatchObject({ type: "lara_ai_signup", email: "priya@example.com", name: "Priya Sharma", company: "Sharma Bakes", consent: true });
  });

  it("records how a new member arrived on their sign-up lead (sent with the profile, or saved at sign-up)", async () => {
    vi.stubGlobal("fetch", supabase());
    await call(putProfile, "PUT", { fullName: "Priya Sharma", acceptTerms: true, attribution: { gclid: "Cj0abc", utmCampaign: "brand", junk: "x" } });
    expect(deliverLead.mock.calls[0]![0]).toMatchObject({ details: { attribution: { gclid: "Cj0abc", utmCampaign: "brand" } } });
    expect(JSON.stringify(deliverLead.mock.calls[0]![0])).not.toContain("junk");
  });

  it("updates an existing profile without sending another lead", async () => {
    rows = [{ id: "member-1", email: "priya@example.com", full_name: "Priya", business_name: null, phone: null, newsletter: false, signup_method: "email", created_at: "2026-11-01T00:00:00Z" }];
    vi.stubGlobal("fetch", supabase());
    const res = await call(putProfile, "PUT", { fullName: "Priya S", acceptTerms: true });
    expect(res.status).toBe(200);
    expect((await res.json()).created).toBe(false);
    const patch = restCalls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("id=eq.member-1");
    expect(patch.body).not.toHaveProperty("terms_accepted_at");
    expect(deliverLead).not.toHaveBeenCalled();
  });

  it("validates details and reports Supabase problems kindly", async () => {
    vi.stubGlobal("fetch", supabase());
    const bad = await call(putProfile, "PUT", { fullName: "", acceptTerms: false });
    expect(bad.status).toBe(400);
    expect(Object.keys((await bad.json()).fieldErrors)).toEqual(expect.arrayContaining(["fullName", "acceptTerms"]));

    vi.stubGlobal("fetch", supabase({ restStatus: 500 }));
    const down = await call(getProfile, "GET");
    expect(down.status).toBe(503);
    expect((await down.json()).code).toBe("profile_unavailable");
  });

  it("deletes the account with the service-role key only when it's configured", async () => {
    vi.stubGlobal("fetch", supabase());
    const off = await call(deleteAccount, "DELETE");
    expect(off.status).toBe(501);
    expect((await off.json()).error).toMatch(/email/i);

    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
    const on = await call(deleteAccount, "DELETE");
    expect(on.status).toBe(200);
    const del = restCalls.find((c) => c.method === "DELETE")!;
    expect(del.url).toBe(`${SUPA}/auth/v1/admin/users/member-1`);
    expect(del.headers.get("authorization")).toBe("Bearer service-role-test");
  });

  it("won't delete the login of someone who is LARA Admin staff", async () => {
    vi.stubGlobal("fetch", supabase({ staff: [{ email: "priya@example.com", role: "owner", factor_id: "f1" }] }));
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
    const res = await call(deleteAccount, "DELETE");
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("staff_login");
    expect(restCalls.some((c) => c.method === "DELETE")).toBe(false);
  });
});
