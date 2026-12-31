import type { Metadata } from "next";
import Link from "next/link";
import { Download, Inbox } from "lucide-react";
import { requireAdmin } from "@/lib/server/staff/access";
import { setLeadStatus } from "../actions";
import { LEAD_STATUSES, LEAD_TYPES, leadAttribution, leadSource, listLeads } from "@/lib/server/leads-store";
import { formatDate, cn } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Leads | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = {
  contact: "Contact",
  roadmap: "Roadmap",
  assistant: "Assistant",
  newsletter: "Newsletter",
  lara_ai_signup: "LARA AI sign-up",
  qsr_consult: "QSR Compass consultation",
};

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const type = (LEAD_TYPES as readonly string[]).includes(sp.type ?? "") ? sp.type : undefined;
  const source = leadSource();
  let leads: Awaited<ReturnType<typeof listLeads>> = [];
  let error: string | undefined;
  try {
    leads = await listLeads({ type });
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not load leads.";
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 font-display text-3xl font-semibold text-fg">
            <Inbox aria-hidden className="size-7 text-accent" /> Leads
          </h1>
          <p className="mt-1 text-sm text-muted">
            Source: {source === "supabase" ? "Supabase" : source === "file" ? "local development file (.data/leads.ndjson)" : "not configured"}. Move each lead
            through the stages — the Insights page uses them for conversion rates.
          </p>
        </div>
        <a href={`/admin/leads.csv${type ? `?type=${type}` : ""}`} className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-medium text-fg hover:border-accent">
          <Download aria-hidden className="size-4" /> Export CSV
        </a>
      </div>

      <nav aria-label="Filter by type" className="mt-6 flex flex-wrap gap-2">
        {[undefined, ...LEAD_TYPES].map((t) => (
          <Link
            key={t ?? "all"}
            href={t ? `/admin/leads?type=${t}` : "/admin/leads"}
            aria-current={type === t ? "page" : undefined}
            className={cn("rounded-full border px-3.5 py-1.5 text-sm", type === t ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric")}
          >
            {t ? TYPE_LABEL[t] : "All"}
          </Link>
        ))}
      </nav>

      {error && <p className="mt-6 rounded-xl bg-danger/10 p-4 text-sm text-danger">{error}</p>}

      {leads.length === 0 && !error ? (
        <p className="mt-10 rounded-2xl border border-dashed border-line-strong bg-white p-10 text-center text-body">No leads yet.</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead className="bg-section-tint text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3">Received</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Business</th>
                <th className="px-4 py-3">Interest</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Message</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {leads.map((l) => {
                const a = leadAttribution(l);
                return (
                  <tr key={l.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDate(l.createdAt)}</td>
                    <td className="px-4 py-3 text-fg">{TYPE_LABEL[l.type] ?? l.type}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-fg">{l.name ?? "—"}</p>
                      <a href={`mailto:${l.email}`} className="text-accent hover:underline">
                        {l.email}
                      </a>
                      {l.phone && <p className="text-muted">{l.phone}</p>}
                    </td>
                    <td className="px-4 py-3 text-body">
                      {l.company ?? "—"}
                      {l.industry && <p className="text-xs text-muted">{l.industry}</p>}
                      {l.country && <p className="text-xs text-muted">{l.country}</p>}
                    </td>
                    <td className="px-4 py-3 text-body">
                      {l.service ?? "—"}
                      {l.budget && <p className="text-xs text-muted">{l.budget}</p>}
                    </td>
                    <td className="px-4 py-3 text-body">
                      {a.channel}
                      {a.campaign && <p className="text-xs text-muted">Campaign: {a.campaign}</p>}
                      {a.keyword && <p className="text-xs text-muted">Keyword: {a.keyword}</p>}
                      {a.landingPage && <p className="text-xs text-muted">Landed on {a.landingPage}</p>}
                    </td>
                    <td className="max-w-sm px-4 py-3 text-body">
                      <p className="line-clamp-3 whitespace-pre-wrap">{l.message ?? "—"}</p>
                    </td>
                    <td className="px-4 py-3">
                      {source === "supabase" ? (
                        // Keyed on the saved stage: React resets forms after an action, so a fresh form shows the new stage straight away.
                        <form key={`${l.id}-${l.status}`} action={setLeadStatus} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={l.id} />
                          <label htmlFor={`st-${l.id}`} className="sr-only">
                            Status
                          </label>
                          <select id={`st-${l.id}`} name="status" defaultValue={l.status === "closed" ? "lost" : l.status} className="rounded-lg border border-line-strong bg-white px-2 py-1 text-sm capitalize">
                            {LEAD_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s[0]!.toUpperCase() + s.slice(1)}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white">
                            Save
                          </button>
                        </form>
                      ) : (
                        <span className="rounded-full bg-section-tint px-2.5 py-1 text-xs capitalize text-muted">{l.status}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-6 text-xs text-muted">Showing the most recent {leads.length} leads. Personal data — handle in line with the privacy policy.</p>
    </>
  );
}
