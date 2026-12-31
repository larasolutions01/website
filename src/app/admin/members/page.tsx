import type { Metadata } from "next";
import Link from "next/link";
import { Download, Search, Users } from "lucide-react";
import { requireAdmin } from "@/lib/server/staff/access";
import { filterMembers, isMemberFilter, loadMembers, MEMBER_FILTERS, type MemberFilter } from "@/lib/server/members";
import { getTool } from "@/lib/ai-tools/registry";
import { Note } from "@/components/admin/ui";
import { fmtInt } from "@/components/admin/format";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Members | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const href = (q: string, filter: MemberFilter) => {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (filter !== "all") p.set("filter", filter);
  const s = p.toString();
  return s ? `?${s}` : "";
};

export default async function MembersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const filter: MemberFilter = isMemberFilter(sp.filter) ? sp.filter : "all";
  const { members, incomplete, notes } = await loadMembers();
  const shown = filterMembers(members, { q, filter });
  const stats = [
    { label: "Members", v: members.length },
    { label: "Newsletter opt-in", v: members.filter((m) => m.newsletter).length },
    { label: "Gave a phone number", v: members.filter((m) => m.phone).length },
    { label: "Used a tool", v: members.filter((m) => m.results > 0).length },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 font-display text-3xl font-semibold text-fg">
            <Users aria-hidden className="size-7 text-accent" /> LARA AI members
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Everyone who completed a free LARA AI sign-up, with what they shared and how they use the tools. Only send marketing emails to members with
            Newsletter = Yes.
          </p>
        </div>
        <a href={`/admin/members.csv${href(q, filter)}`} className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-medium text-fg hover:border-accent">
          <Download aria-hidden className="size-4" /> Export CSV
        </a>
      </div>

      {notes.length > 0 && (
        <div className="mt-5 space-y-2">
          {notes.map((n) => (
            <Note key={n} tone="warning">
              {n}
            </Note>
          ))}
        </div>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-line bg-white p-4">
            <dt className="text-sm text-muted">{s.label}</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-fg">{fmtInt(s.v)}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <form method="get" className="relative" role="search">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <label htmlFor="member-search" className="sr-only">
            Search members
          </label>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            id="member-search"
            name="q"
            defaultValue={q}
            placeholder="Search name, email, business, phone"
            className="h-10 w-72 max-w-full rounded-full border border-line-strong bg-white pl-9 pr-4 text-sm focus:border-accent focus:outline-none"
          />
        </form>
        <nav aria-label="Filter members" className="flex flex-wrap gap-2">
          {MEMBER_FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/admin/members${href(q, f.key)}`}
              aria-current={filter === f.key ? "page" : undefined}
              className={cn("rounded-full border px-3.5 py-1.5 text-sm", filter === f.key ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric")}
            >
              {f.label}
            </Link>
          ))}
        </nav>
      </div>

      {shown.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line-strong bg-white p-10 text-center text-body">
          {members.length === 0 ? "No members yet." : "No members match this search or filter."}
        </p>
      ) : (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="bg-section-tint text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Business</th>
                <th className="px-4 py-3">Sign-up</th>
                <th className="px-4 py-3">Newsletter</th>
                <th className="px-4 py-3">Activity</th>
                <th className="px-4 py-3">Last sign-in</th>
                <th className="px-4 py-3">First came from</th>
                <th className="px-4 py-3">Lead stage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((m) => (
                <tr key={m.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDate(m.joinedAt)}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-fg">{m.name}</p>
                    <a href={`mailto:${m.email}`} className="text-accent hover:underline">
                      {m.email}
                    </a>
                    {m.phone && (
                      <p>
                        <a href={`tel:${m.phone.replace(/[^\d+]/g, "")}`} className="text-muted hover:text-fg">
                          {m.phone}
                        </a>
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-body">{m.business || "—"}</td>
                  <td className="px-4 py-3 text-body">{m.method}</td>
                  <td className="px-4 py-3">
                    <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", m.newsletter ? "bg-fresh/15 text-[#0b6b58]" : "bg-section-tint text-muted")}>{m.newsletter ? "Yes" : "No"}</span>
                  </td>
                  <td className="px-4 py-3 text-body">
                    {m.results > 0 ? (
                      <>
                        <p className="text-fg">{fmtInt(m.results)} result{m.results === 1 ? "" : "s"}</p>
                        {m.favouriteTool && <p className="text-xs text-muted">Most used: {getTool(m.favouriteTool)?.name ?? m.favouriteTool}</p>}
                        {m.lastUsedAt && <p className="text-xs text-muted">Last used {formatDate(m.lastUsedAt)}</p>}
                      </>
                    ) : (
                      <span className="text-muted">Not used yet</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted">{m.lastSignInAt ? formatDate(m.lastSignInAt) : "—"}</td>
                  <td className="px-4 py-3 text-body">
                    {m.channel}
                    {m.campaign && <p className="text-xs text-muted">Campaign: {m.campaign}</p>}
                  </td>
                  <td className="px-4 py-3">
                    {m.stage ? (
                      <Link href="/admin/leads?type=lara_ai_signup" className="rounded-full bg-section-tint px-2.5 py-1 text-xs capitalize text-fg hover:bg-accent/10">
                        {m.stage}
                      </Link>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        Showing {fmtInt(shown.length)} of {fmtInt(members.length)} members. Personal data — handle in line with the privacy policy. Change a member&apos;s stage in{" "}
        <Link href="/admin/leads?type=lara_ai_signup" className="text-accent hover:underline">
          Leads
        </Link>
        .
      </p>

      {incomplete.length > 0 && (
        <details className="mt-10 rounded-2xl border border-line bg-white p-5">
          <summary className="cursor-pointer font-display text-lg font-semibold text-fg">
            Started but didn&apos;t finish sign-up <span className="text-sm font-normal text-muted">({fmtInt(incomplete.length)})</span>
          </summary>
          <p className="mt-2 text-sm text-muted">
            Accounts created without completing the profile — usually an unconfirmed email. Don&apos;t add these to marketing lists; a short reminder about
            finishing sign-up is the most you should send.
          </p>
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2 pr-4">Started</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Method</th>
                <th className="py-2">Email confirmed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {incomplete.map((a) => (
                <tr key={a.email + a.createdAt}>
                  <td className="whitespace-nowrap py-2 pr-4 text-muted">{formatDate(a.createdAt)}</td>
                  <td className="py-2 pr-4 text-fg">{a.email}</td>
                  <td className="py-2 pr-4 text-body">{a.method}</td>
                  <td className="py-2 text-body">{a.confirmed ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}
