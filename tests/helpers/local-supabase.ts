/**
 * Tests that need a real database run only when TEST_SUPABASE_URL is set, and
 * only against a Supabase on this computer. They never read .env.local.
 * See docs/ADMIN.md → "Testing the staff logins".
 */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";

export const TEST_URL = (process.env.TEST_SUPABASE_URL ?? "").replace(/\/+$/, "");
export const hasLocalSupabase = Boolean(TEST_URL);

if (hasLocalSupabase && !["127.0.0.1", "localhost"].includes(new URL(TEST_URL).hostname)) {
  throw new Error("TEST_SUPABASE_URL must be a Supabase running on this computer. Never test against the live database.");
}

const SERVICE = process.env.TEST_SUPABASE_SERVICE_KEY ?? "";
export const PUBLIC_KEY = process.env.TEST_SUPABASE_PUBLISHABLE_KEY ?? "";

/** Server settings pointing at the local database (what the app reads from process.env). */
export const testEnv = {
  SUPABASE_URL: TEST_URL,
  NEXT_PUBLIC_SUPABASE_URL: TEST_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLIC_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE,
};

const headers = (key: string, token = key) => ({ apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" });

async function send(url: string, init: RequestInit) {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, ok: res.ok, body: body as any };
}

export const rest = (path: string, init: RequestInit = {}, key = SERVICE, token = key) =>
  send(`${TEST_URL}/rest/v1/${path}`, { ...init, headers: { ...headers(key, token), Prefer: "return=representation", ...init.headers } });
export const rpc = (fn: string, args: Record<string, unknown>, key = SERVICE, token = key) => rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }, key, token);
export const auth = (path: string, init: RequestInit = {}, key = SERVICE, token = key) => send(`${TEST_URL}/auth/v1/${path}`, { ...init, headers: headers(key, token) });

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("hex");
export const newEmail = (who = "person") => `${who}-${randomUUID().slice(0, 8)}@example.test`;

export async function createUser(email: string, password = "made-up-password-1") {
  const r = await auth("admin/users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true }) });
  if (!r.ok) throw new Error(`createUser ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id as string;
}

/** An access token from an ordinary email + password sign-in (what an AI Lab member has). */
export async function memberToken(email: string, password = "made-up-password-1") {
  const r = await auth("token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) }, PUBLIC_KEY);
  if (!r.ok) throw new Error(`memberToken ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.access_token as string;
}

/** The 6-digit code an authenticator app would show for this secret. */
export function totp(secret: string, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "")) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const o = mac[19]! & 15;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const LOCK = path.join(tmpdir(), "lara-local-supabase-test.lock");
/**
 * Test files run side by side but share one database, with one set of owners and
 * one row of company settings. Call this first in each file that uses it, so the
 * files take turns. A lock left behind by a crashed run expires.
 */
export function takeTurns() {
  if (!hasLocalSupabase) return;
  beforeAll(async () => {
    for (;;) {
      try {
        mkdirSync(LOCK);
        return;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        const age = Date.now() - (statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (age > 60_000) rmSync(LOCK, { recursive: true, force: true });
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }, 90_000);
  afterAll(() => rmSync(LOCK, { recursive: true, force: true }));
}
