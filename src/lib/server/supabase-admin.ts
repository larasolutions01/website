/**
 * Server-only Supabase access with the service-role key (bypasses RLS) — for
 * the admin dashboard and for writing usage records. Never import in browser code.
 */
type Env = Record<string, string | undefined>;

export function serviceRest(env: Env = process.env) {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) return null;
  return {
    url,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
  };
}

/** GET rows from a PostgREST table with the service key. Throws on HTTP errors. */
export async function serviceSelect<T>(table: string, query: Record<string, string>, { env = process.env, fetchImpl = fetch }: { env?: Env; fetchImpl?: typeof fetch } = {}): Promise<T[]> {
  const svc = serviceRest(env);
  if (!svc) throw new Error("Supabase service access is not configured");
  const res = await fetchImpl(`${svc.url}/rest/v1/${table}?${new URLSearchParams(query)}`, { headers: svc.headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Supabase ${table} responded ${res.status}`);
  return (await res.json()) as T[];
}
