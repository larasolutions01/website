/**
 * Staff sign-in for real: Supabase Auth, authenticator codes and the database,
 * then the running site. Needs a local Supabase; the last part also needs the
 * site running against it (TEST_BASE_URL). See docs/ADMIN.md.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE, createSessionToken } from "@/lib/server/admin-auth";
import { finishInvite, finishPasswordReset, finishSignIn, isStaffLogin, readInvite, requestPasswordReset, startInvite, startSignIn } from "@/lib/server/staff/sign-in";
import { analyticsAllowed } from "@/lib/analytics";
import { auth, createUser, hasLocalSupabase, memberToken, newEmail, newToken, PUBLIC_KEY, rest, rpc, sha256, takeTurns, testEnv, totp } from "./helpers/local-supabase";
import type { Role } from "@/lib/staff/roles";

takeTurns();

const PASSWORD = "a made-up long password";
const client = () => ({ ip: `test-${randomUUID()}`, userAgent: "vitest" });
let owner = "";

async function invite(role: Role, email = newEmail(role)) {
  const token = newToken();
  const r = await rpc("staff_create_invite", { p_actor: owner, p_token_hash: sha256(token), p_email: email, p_name: `Test ${role}`, p_role: role });
  expect(r.ok, JSON.stringify(r.body)).toBe(true);
  return { token, email };
}
/** Go through the invite exactly as a person would. */
async function join(role: Role, email?: string, password = PASSWORD) {
  const inv = await invite(role, email);
  const one = await startInvite(inv.token, password, client());
  if (!one.ok) throw new Error(one.error);
  const two = await finishInvite(inv.token, one.pending, one.factorId, totp(one.secret), client());
  if (!two.ok) throw new Error(two.error);
  const id = (await rest(`staff_members?email=eq.${inv.email}&select=user_id`)).body[0].user_id as string;
  return { id, email: inv.email, secret: one.secret, factorId: one.factorId, session: two.session, token: inv.token };
}

beforeAll(async () => {
  if (!hasLocalSupabase) return;
  for (const [k, v] of Object.entries(testEnv)) vi.stubEnv(k, v);
  const email = newEmail("live-owner");
  owner = await createUser(email);
  const r = await rest("staff_members", { method: "POST", body: JSON.stringify({ user_id: owner, email, full_name: "Live Owner", role: "owner", factor_id: randomUUID() }) });
  expect(r.ok, JSON.stringify(r.body)).toBe(true);
});
afterAll(() => vi.unstubAllEnvs());

describe.skipIf(!hasLocalSupabase)("signing in", { concurrent: true, timeout: 20_000 }, () => {
  it("takes an invited person from link to session, then lets them sign in again", async () => {
    const p = await join("accounts");
    expect((await rpc("staff_session_lookup", { p_token_hash: sha256(p.session) })).body[0].role).toBe("accounts");
    const c = client();
    const one = await startSignIn(p.email.toUpperCase(), PASSWORD, c);
    if (!one.ok) throw new Error(one.error);
    // The password step alone opens nothing.
    expect((await rpc("staff_session_lookup", { p_token_hash: sha256(one.pending) })).body).toEqual([]);
    expect((await finishSignIn(one.pending, "000000", c)).ok).toBe(false);
    const two = await finishSignIn(one.pending, totp(p.secret), c);
    expect(two).toMatchObject({ ok: true, role: "accounts" });
    // The link can't be used again.
    expect((await readInvite(p.token, client())).ok).toBe(false);
  });

  it("refuses an AI Lab member with a correct password", async () => {
    const email = newEmail("ailab");
    await createUser(email, PASSWORD);
    const wrong = await startSignIn(email, "not the password", client());
    const right = await startSignIn(email, PASSWORD, client());
    expect(right.ok).toBe(false);
    expect(right).toEqual(wrong); // gives nothing away
  });

  it("refuses an authenticator the member added for themselves", async () => {
    // A password thief who isn't past the authenticator must not be able to swap it.
    const p = await join("accounts");
    const token = await memberToken(p.email, PASSWORD);
    const enrol = await auth("factors", { method: "POST", body: JSON.stringify({ factor_type: "totp", friendly_name: "mine" }) }, PUBLIC_KEY, token);
    expect(enrol.ok).toBe(false);
    const drop = await auth(`factors/${p.factorId}`, { method: "DELETE" }, PUBLIC_KEY, token);
    expect(drop.ok).toBe(false);
  });

  it("refuses someone who was removed, between the two steps and afterwards", async () => {
    const p = await join("accounts");
    const one = await startSignIn(p.email, PASSWORD, client());
    if (!one.ok) throw new Error(one.error);
    await rpc("staff_remove", { p_actor: owner, p_user: p.id });
    expect((await finishSignIn(one.pending, totp(p.secret), client())).ok).toBe(false);
    expect((await startSignIn(p.email, PASSWORD, client())).ok).toBe(false);
    expect((await rpc("staff_session_lookup", { p_token_hash: sha256(p.session) })).body).toEqual([]);
  });

  it("makes an existing AI Lab member prove their own password on an invite", async () => {
    const email = newEmail("both");
    await createUser(email, PASSWORD);
    const inv = await invite("viewer", email);
    expect(await startInvite(inv.token, "a different long password", client())).toMatchObject({ ok: false });
    expect(await startInvite(inv.token, PASSWORD, client())).toMatchObject({ ok: true });
  });

  it("wants a long password on an invite", async () => {
    const inv = await invite("viewer");
    expect(await startInvite(inv.token, "short", client())).toMatchObject({ ok: false, error: expect.stringContaining("12") });
  });

  it("replaces the authenticator after a reset, and the old one stops working", async () => {
    const p = await join("viewer");
    const token = newToken();
    await rpc("staff_create_reset", { p_actor: owner, p_user: p.id, p_token_hash: sha256(token) });
    expect(await startSignIn(p.email, PASSWORD, client())).toMatchObject({ ok: false, error: expect.stringContaining("reset") });
    const one = await startInvite(token, PASSWORD, client());
    if (!one.ok) throw new Error(one.error);
    expect(await finishInvite(token, one.pending, one.factorId, totp(one.secret), client())).toMatchObject({ ok: true, role: "viewer" });
    const again = await startSignIn(p.email, PASSWORD, client());
    if (!again.ok) throw new Error(again.error);
    expect((await finishSignIn(again.pending, totp(p.secret), client())).ok).toBe(false);
    expect((await finishSignIn(again.pending, totp(one.secret), client())).ok).toBe(true);
  });

  it("stops guessing after five wrong passwords or codes", async () => {
    const p = await join("viewer");
    const c = client();
    for (let i = 0; i < 5; i++) await startSignIn(p.email, `wrong ${i}`, c);
    expect(await startSignIn(p.email, PASSWORD, c)).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
    const one = await startSignIn(p.email, PASSWORD, client()); // the real person, elsewhere, isn't locked out
    if (!one.ok) throw new Error(one.error);
    for (let i = 0; i < 5; i++) await finishSignIn(one.pending, "000000", client());
    expect(await finishSignIn(one.pending, totp(p.secret), client())).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
  });

  it("knows which logins are staff", async () => {
    const p = await join("viewer");
    expect(await isStaffLogin(p.id)).toBe(true);
    expect(await isStaffLogin(await createUser(newEmail()))).toBe(false);
  });
});

describe.skipIf(!hasLocalSupabase)("a forgotten password", { concurrent: true, timeout: 20_000 }, () => {
  const NEW = "another made-up long password";
  const mails: { to: string[]; text: string }[] = [];
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    vi.stubEnv("RESEND_API_KEY", "made-up");
    vi.stubEnv("EMAIL_FROM", "LARA <a@example.test>");
    // Nothing is really emailed: this stands in for the email service only.
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (!String(input).startsWith("https://api.resend.com/")) return realFetch(input, init);
      mails.push(JSON.parse(String(init.body)));
      return Response.json({ id: "made-up" });
    });
  });
  afterAll(() => vi.unstubAllGlobals());
  const mailsTo = (email: string) => mails.filter((m) => m.to.includes(email));
  /** Ask for the email and return the secret part of its link. */
  async function link(email: string) {
    expect(await requestPasswordReset(email, client())).toEqual({ ok: true });
    return /\/admin\/reset-password#(\S+)/.exec(mailsTo(email).at(-1)!.text)![1]!;
  }

  it("changes it with the emailed link and the authenticator code, and signs out everywhere", async () => {
    const p = await join("accounts");
    const done = await finishPasswordReset(await link(p.email), "", NEW, totp(p.secret), client());
    expect(done).toMatchObject({ ok: true, role: "accounts" });
    if (!done.ok) return;
    expect((await rpc("staff_session_lookup", { p_token_hash: sha256(done.session) })).body[0].role).toBe("accounts");
    expect((await rpc("staff_session_lookup", { p_token_hash: sha256(p.session) })).body).toEqual([]);
    expect((await startSignIn(p.email, PASSWORD, client())).ok).toBe(false);
    const again = await startSignIn(p.email, NEW, client());
    if (!again.ok) throw new Error(again.error);
    expect((await finishSignIn(again.pending, totp(p.secret), client())).ok).toBe(true); // the same authenticator still works
    const log = await rest(`staff_activity?actor_id=eq.${p.id}&action=eq.password.reset&select=details`);
    expect(log.body).toHaveLength(1);
    expect(JSON.stringify(log.body)).not.toContain(NEW);
  });

  it("changes nothing without the right code, and lets the person try again", async () => {
    const p = await join("viewer");
    const token = await link(p.email);
    const wrong = await finishPasswordReset(token, "", NEW, "000000", client());
    expect(wrong).toMatchObject({ ok: false, error: expect.stringContaining("code") });
    expect((await startSignIn(p.email, NEW, client())).ok).toBe(false);
    if (wrong.ok || !wrong.pending) throw new Error("no way to try again");
    // The proof of the email alone opens nothing.
    expect((await rpc("staff_session_lookup", { p_token_hash: sha256(wrong.pending) })).body).toEqual([]);
    expect(await finishPasswordReset(token, wrong.pending, NEW, totp(p.secret), client())).toMatchObject({ ok: true });
  });

  it("works once: a used or made-up link is refused", async () => {
    const p = await join("viewer");
    const token = await link(p.email);
    expect((await finishPasswordReset(token, "", NEW, totp(p.secret), client())).ok).toBe(true);
    for (const t of [token, "0".repeat(56), "", "../user"]) expect(await finishPasswordReset(t, "", PASSWORD, totp(p.secret), client()), t).toMatchObject({ ok: false, error: expect.stringContaining("link") });
    expect((await startSignIn(p.email, NEW, client())).ok).toBe(true);
  });

  it("emails staff only, and gives the same answer to everyone", async () => {
    const member = newEmail("ailab");
    await createUser(member);
    const gone = await join("accounts");
    await rpc("staff_remove", { p_actor: owner, p_user: gone.id });
    for (const email of [member, gone.email, newEmail("nobody")]) {
      expect(await requestPasswordReset(email, client())).toEqual({ ok: true });
      expect(mailsTo(email)).toEqual([]);
    }
  });

  it("refuses a link that belongs to an AI Lab member, or to someone removed since", async () => {
    const email = newEmail("ailab");
    await createUser(email);
    const made = await auth("admin/generate_link", { method: "POST", body: JSON.stringify({ type: "recovery", email }) });
    expect(await finishPasswordReset(made.body.hashed_token, "", NEW, "123456", client())).toMatchObject({ ok: false, error: expect.stringContaining("link") });
    const p = await join("accounts");
    const token = await link(p.email);
    await rpc("staff_remove", { p_actor: owner, p_user: p.id });
    expect((await finishPasswordReset(token, "", NEW, totp(p.secret), client())).ok).toBe(false);
  });

  it("wants a long, different password, and keeps the link usable until it gets one", async () => {
    const p = await join("viewer");
    const token = await link(p.email);
    expect(await finishPasswordReset(token, "", "short", totp(p.secret), client())).toMatchObject({ ok: false, error: expect.stringContaining("12") });
    const same = await finishPasswordReset(token, "", PASSWORD, totp(p.secret), client());
    expect(same).toMatchObject({ ok: false, error: expect.stringContaining("different") });
    if (same.ok) return;
    expect((await finishPasswordReset(token, same.pending!, NEW, totp(p.secret), client())).ok).toBe(true);
  });

  it("limits guesses at the code, and emails to one person", async () => {
    const p = await join("viewer");
    let r = await finishPasswordReset(await link(p.email), "", NEW, "000000", client());
    for (let i = 0; i < 4 && !r.ok; i++) r = await finishPasswordReset("", r.pending ?? "", NEW, "000000", client());
    if (r.ok) throw new Error("a wrong code worked");
    expect(await finishPasswordReset("", r.pending ?? "", NEW, totp(p.secret), client())).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
    const q = await join("viewer");
    for (let i = 0; i < 5; i++) await requestPasswordReset(q.email, client());
    expect(mailsTo(q.email)).toHaveLength(3);
  });
});

const BASE = process.env.TEST_BASE_URL ?? "";
describe.skipIf(!hasLocalSupabase || !BASE)("the running site", { concurrent: true, timeout: 60_000 }, () => {
  const get = async (path: string, cookie = "") => {
    const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
    const html = await r.text();
    // Next may answer a redirect in the page itself once it has started streaming.
    const to = r.headers.get("location") ?? /NEXT_REDIRECT;replace;([^;]+);/.exec(html)?.[1] ?? null;
    return { status: r.status, to: to && to.replace(BASE, ""), html, headers: r.headers };
  };
  const NO_ID = "22222222-2222-4222-8222-222222222222";
  const PAGES = ["", "/invoices", "/quotes/new", "/clients", "/clients/new", "/settings", `/invoices/${NO_ID}`, `/invoices/${NO_ID}/edit`, `/invoices/${NO_ID}/send`, "/credit-notes", "/payments", "/payments/new", "/payments/refund", `/payments/${NO_ID}`, "/sales", `/clients/${NO_ID}/statement`, `/statements/${NO_ID}/send`].map((p) => `/admin/accounts${p}`).concat("/admin/staff", "/admin/activity");
  const LEADS = ["/admin", "/admin/leads", "/admin/members"];
  const CSV = ["/admin/leads.csv", "/admin/members.csv"];

  it("closes Accounts to strangers, the old password, AI Lab members and removed staff", async () => {
    const email = newEmail("ailab");
    await createUser(email);
    const removed = await join("accounts");
    await rpc("staff_remove", { p_actor: owner, p_user: removed.id });
    const old = `${ADMIN_COOKIE}=${await createSessionToken()}`;
    expect((await get("/admin/leads", old)).to).toBeNull(); // proves the old-password cookie is a working one
    for (const cookie of ["", old, `lara_staff=${await memberToken(email)}`, `lara_staff=${removed.session}`, `lara_staff_pending=${await memberToken(email)}`]) {
      for (const p of PAGES) expect((await get(p, cookie)).to, p).toBe("/admin/login");
      for (const p of [`invoices/${NO_ID}/pdf`, `statements/${NO_ID}/pdf`, "logo"]) expect((await get(`/admin/accounts/${p}`, cookie)).status, p).toBe(401);
    }
  });

  it("gives each role its own pages and exports only", async () => {
    for (const role of ["owner", "admin", "accounts", "viewer"] as const) {
      const cookie = `lara_staff=${(await join(role)).session}`;
      const opens = async (p: string) => (await get(p, cookie)).to === null;
      const insights = role === "owner" || role === "admin";
      expect(await opens("/admin/accounts"), `${role} accounts`).toBe(role !== "admin");
      for (const p of ["/admin/staff", "/admin/activity"]) expect(await opens(p), `${role} ${p}`).toBe(role === "owner");
      for (const p of LEADS) expect(await opens(p), `${role} ${p}`).toBe(insights);
      for (const p of CSV) expect((await get(p, cookie)).status, `${role} ${p}`).toBe(insights ? 200 : 403);
    }
  });

  it("never caches or indexes Accounts, and loads no analytics", async () => {
    const r = await get("/admin/accounts", `lara_staff=${(await join("accounts")).session}`);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("x-robots-tag")).toContain("noindex");
    expect(r.html).toContain("Accounts");
  });

  it("won't let staff delete their login from the AI Lab", async () => {
    const p = await join("accounts");
    const del = (token: string) => fetch(`${BASE}/api/lara-ai/account`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    expect((await del(await memberToken(p.email, PASSWORD))).status).toBe(409);
    const email = newEmail("ailab");
    await createUser(email);
    expect((await del(await memberToken(email))).status).toBe(200);
  });
});

describe("analytics", () => {
  it("stays off the whole admin area and on elsewhere", () => {
    expect(["/admin", "/admin/accounts", "/admin/invite"].map(analyticsAllowed)).toEqual([false, false, false]);
    expect(["/", "/ai-lab", "/administration", null].map(analyticsAllowed)).toEqual([true, true, true, true]);
  });
});
