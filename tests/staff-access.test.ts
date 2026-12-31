/**
 * Who can open what in /admin. Runs the real pages, exports and actions with a
 * stand-in for Supabase, so it needs no database. The same checks run against a
 * real one in staff-live.test.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, ADMIN_COOKIE } from "@/lib/server/admin-auth";
import { can, homeFor, PERMISSIONS, ROLES, type Role } from "@/lib/staff/roles";
import { sha256 } from "./helpers/local-supabase";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string | { name: string }) => void jar.delete(typeof n === "string" ? n : n.name),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  usePathname: () => "/admin",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const STAFF_COOKIE = "lara_staff";
const sessions = new Map<string, Role>();
let writes: string[] = [];

beforeEach(() => {
  jar.clear();
  sessions.clear();
  writes = [];
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery staple");
  vi.stubEnv("ADMIN_SESSION_SECRET", "x".repeat(40));
  vi.stubEnv("SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    if (url.endsWith("/rpc/staff_session_lookup")) {
      const role = sessions.get(JSON.parse(String(init.body)).p_token_hash);
      return Response.json(role ? [{ user_id: "11111111-1111-4111-8111-111111111111", email: "p@example.test", full_name: "Test Person", role }] : []);
    }
    if ((init.method ?? "GET") !== "GET") writes.push(`${init.method} ${url}`);
    return Response.json(url.includes("/auth/v1/admin/users") ? { users: [] } : []);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const TOKEN = "a".repeat(64);
const signInAs = (role: Role) => {
  sessions.set(sha256(TOKEN), role);
  jar.set(STAFF_COOKIE, TOKEN);
};
const useOldPassword = async () => void jar.set(ADMIN_COOKIE, await createSessionToken());

/** "ok", or where it sent the person, or the refused status. */
async function open(run: () => unknown) {
  try {
    const out = await run();
    if (out instanceof Response) return out.ok ? "ok" : String(out.status);
    return "ok";
  } catch (e) {
    const m = /^REDIRECT (.+)$/.exec((e as Error).message);
    if (m) return m[1]!;
    throw e;
  }
}

const ADMIN_DIR = path.resolve(__dirname, "../src/app/admin");
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const rel = (f: string) => path.relative(ADMIN_DIR, f).replaceAll("\\", "/");
const entries = filesUnder(ADMIN_DIR).filter((f) => /[\\/](page\.tsx|route\.ts)$/.test(f)).map(rel);

const pageProps = { searchParams: Promise.resolve({}), params: Promise.resolve({}) };
async function openEntry(file: string) {
  const mod = await import(/* @vite-ignore */ path.join(ADMIN_DIR, file));
  return open(() => (file.endsWith("route.ts") ? mod.GET(new Request("http://localhost/admin"), pageProps) : mod.default(pageProps)));
}

const accountsEntries = entries.filter((f) => f.startsWith("accounts/"));
const ownerEntries = entries.filter((f) => f.startsWith("staff/") || f.startsWith("activity/"));
const insightEntries = entries.filter((f) => ["page.tsx", "leads/page.tsx", "leads.csv/route.ts", "members/page.tsx", "members.csv/route.ts"].includes(f));

describe("roles", () => {
  it("gives each role exactly what was agreed", () => {
    const table = Object.fromEntries(ROLES.map((r) => [r, PERMISSIONS.filter((p) => can(r, p))]));
    expect(table).toEqual({
      owner: ["insights", "accounts:read", "accounts:write", "accounts:bank", "staff"],
      admin: ["insights"],
      accounts: ["accounts:read", "accounts:write"],
      viewer: ["accounts:read"],
    });
  });
  it("sends each role to a page it can open", () => {
    expect(ROLES.map(homeFor)).toEqual(["/admin", "/admin", "/admin/accounts", "/admin/accounts"]);
  });
});

describe("every page and export is covered by these tests", () => {
  it("knows about each one", () => {
    const open = ["login/page.tsx", "invite/page.tsx"];
    expect(entries.filter((f) => ![...open, ...accountsEntries, ...ownerEntries, ...insightEntries].includes(f))).toEqual([]);
    expect(accountsEntries.length).toBeGreaterThan(0);
    expect(ownerEntries.length).toBe(2);
    expect(insightEntries.length).toBe(5);
  });
  it("checks access inside every admin action", () => {
    const OPEN = ["login", "logout", "staffSignIn", "staffCode", "inspectInvite", "invitePassword", "inviteCode"];
    for (const f of filesUnder(ADMIN_DIR).filter((f) => /\.tsx?$/.test(f))) {
      const src = readFileSync(f, "utf8");
      if (!/^\s*["']use server["']/m.test(src)) continue;
      expect(src.trimStart().startsWith('"use server"'), `${rel(f)}: keep actions in their own file`).toBe(true);
      const parts = src.split(/^export async function /m).slice(1);
      for (const p of parts) {
        const name = /^\w+/.exec(p)![0];
        if (OPEN.includes(name)) continue;
        const guard = rel(f).startsWith("accounts/") ? /await requireStaff\("accounts:(write|bank)"/ : /await (requireStaff\("|requireAdmin\()/;
        expect(guard.test(p.slice(0, 400)), `${rel(f)} → ${name} must check access first`).toBe(true);
      }
    }
  });
});

describe.each(accountsEntries)("accounts: %s", (file) => {
  const refused = file.endsWith("route.ts") ? "401" : "/admin/login";
  it("is closed to someone who isn't signed in", async () => expect(await openEntry(file)).toBe(refused));
  it("is closed to the old shared password", async () => {
    await useOldPassword();
    expect(await openEntry(file)).toBe(refused);
  });
  it("is closed to an AI Lab member's token", async () => {
    jar.set(STAFF_COOKIE, "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMTEifQ.c2lnbmF0dXJl");
    expect(await openEntry(file)).toBe(refused);
  });
  it("is closed to a removed staff member", async () => {
    signInAs("accounts");
    expect(await openEntry(file)).toBe("ok");
    sessions.clear();
    expect(await openEntry(file)).toBe(refused);
  });
  it("is closed to the Admin role", async () => {
    signInAs("admin");
    expect(await openEntry(file)).toBe(file.endsWith("route.ts") ? "403" : "/admin");
  });
  it.each(["owner", "accounts", "viewer"] as const)("opens for %s", async (role) => {
    signInAs(role);
    expect(await openEntry(file)).toBe("ok");
  });
});

describe.each(insightEntries)("leads, members and insights: %s", (file) => {
  const isRoute = file.endsWith("route.ts");
  it.each(["accounts", "viewer"] as const)("is closed to %s, even with the old password too", async (role) => {
    await useOldPassword();
    signInAs(role);
    expect(await openEntry(file)).toBe(isRoute ? "403" : "/admin/accounts");
  });
  it.each(["owner", "admin"] as const)("opens for %s", async (role) => {
    signInAs(role);
    expect(await openEntry(file)).toBe("ok");
  });
  it("still opens with the old password, for now", async () => {
    await useOldPassword();
    expect(await openEntry(file)).toBe("ok");
  });
  it("is closed when not signed in", async () => expect(await openEntry(file)).toBe(isRoute ? "401" : "/admin/login"));
});

describe.each(ownerEntries)("owners only: %s", (file) => {
  it.each(["admin", "accounts", "viewer"] as const)("is closed to %s", async (role) => {
    signInAs(role);
    expect(await openEntry(file)).toBe(homeFor(role));
  });
  it("is closed to the old password", async () => {
    await useOldPassword();
    expect(await openEntry(file)).toBe("/admin/login");
  });
  it("opens for an owner", async () => {
    signInAs("owner");
    expect(await openEntry(file)).toBe("ok");
  });
});

describe("actions", () => {
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  it("won't change a lead for Accounts or Viewer", async () => {
    const { setLeadStatus } = await import("@/app/admin/actions");
    const f = form({ id: "11111111-1111-4111-8111-111111111111", status: "won" });
    for (const role of ["accounts", "viewer"] as const) {
      signInAs(role);
      expect(await open(() => setLeadStatus(f))).toBe("/admin/accounts");
    }
    expect(writes).toEqual([]);
    signInAs("admin");
    expect(await open(() => setLeadStatus(f))).toBe("ok");
    expect(writes).toHaveLength(1);
  });
  it("won't let anyone but an owner change staff", async () => {
    const a = await import("@/app/admin/staff/actions");
    const f = form({ userId: "11111111-1111-4111-8111-111111111111", inviteId: "11111111-1111-4111-8111-111111111111", email: "x@example.test", name: "Someone", role: "owner" });
    const calls = [() => a.inviteStaff({}, f), () => a.resetAuthenticator({}, f), () => a.changeRole({}, f), () => a.removeStaff({}, f), () => a.cancelInvite({}, f)];
    for (const role of ["admin", "accounts", "viewer"] as const) {
      signInAs(role);
      for (const c of calls) expect(await open(c)).toBe(homeFor(role));
    }
    jar.clear();
    await useOldPassword();
    for (const c of calls) expect(await open(c)).toBe("/admin/login");
    expect(writes).toEqual([]);
  });
});
