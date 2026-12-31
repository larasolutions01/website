import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, BarChart3 } from "lucide-react";
import { requireAdmin } from "@/lib/server/staff/access";
import { loadInsights } from "@/lib/server/insights/data";
import { latestMembers } from "@/lib/server/members";
import { formatDate } from "@/lib/utils";
import { isRangeKey, RANGES, type RangeKey } from "@/lib/server/insights/compute";
import { BarList, Card, Meter, Note, RangeTabs, SectionTitle, SegmentedBar, StatTile } from "@/components/admin/ui";
import { ColumnChart } from "@/components/admin/ColumnChart";
import { VIZ, fmtInt, fmtPct, fmtUsd } from "@/components/admin/format";

export const metadata: Metadata = { title: { absolute: "Insights | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const TOOL_NAMES: Record<string, string> = {
  "caption-generator": "Caption Generator",
  "email-writer": "Email Writer",
  "growthmind-lite": "GrowthMind Lite",
  "bio-generator": "Bio Generator",
  "seo-generator": "SEO Generator",
};
const OUTCOME_NAMES: Record<string, string> = {
  ok: "Success",
  blocked: "Blocked by safety filter",
  incomplete: "Incomplete answer",
  timeout: "Timed out",
  upstream: "Google unavailable",
  daily_limit: "Free quota reached",
};

export default async function InsightsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const range: RangeKey = isRangeKey(sp.range) ? sp.range : "30d";
  const [{ insights: d, notes }, latest] = await Promise.all([loadInsights(range), latestMembers(6)]);
  const period = RANGES[range].days ? `${RANGES[range].days} days` : "period";
  const kpi = (id: string) => d.kpis.find((k) => k.id === id)!;
  const renameTools = (rows: typeof d.laraAi.byTool) => rows.map((r) => ({ ...r, label: TOOL_NAMES[r.label] ?? r.label }));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 font-display text-3xl font-semibold text-fg">
            <BarChart3 aria-hidden className="size-7 text-accent" /> Insights
          </h1>
          <p className="mt-1 text-sm text-muted">
            {d.range.label} · enquiries, sources, LARA AI and AI cost from your own data. Days are counted in India time.
          </p>
        </div>
        <RangeTabs current={range} />
      </div>

      {notes.length > 0 && (
        <div className="mt-6 space-y-2">
          {notes.map((n) => (
            <Note key={n} tone="warning">
              {n}
            </Note>
          ))}
        </div>
      )}

      {/* Headline numbers */}
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {d.kpis.map((k) => (
          <StatTile key={k.id} kpi={k} periodLabel={period} upIsGood={k.id === "cost" ? null : true} />
        ))}
      </div>

      {/* Leads */}
      <SectionTitle id="leads" note="Every form and sign-up, by week or day. Hover a column for exact numbers.">
        Leads
      </SectionTitle>
      <Card title="Leads over time" subtitle={`Grouped by ${d.trend.unit}`}>
        <ColumnChart
          label={`Leads per ${d.trend.unit}, ${d.range.label.toLowerCase()}`}
          series={[
            { name: "Enquiries", color: VIZ.series[0] },
            { name: "LARA AI sign-ups", color: VIZ.series[1] },
            { name: "Newsletter", color: VIZ.series[2] },
          ]}
          buckets={d.trend.buckets.map((b) => ({ label: b.label, values: [b.enquiry, b.lara_ai_signup, b.newsletter] }))}
        />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Pipeline" subtitle="Update stages in Leads; spam is left out of the rates">
          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              { label: "Contacted", v: d.pipeline.rates.contacted },
              { label: "Qualified", v: d.pipeline.rates.qualified },
              { label: "Won", v: d.pipeline.rates.winRate },
            ].map((r) => (
              <div key={r.label} className="rounded-xl bg-section-tint px-2 py-3">
                <p className="font-display text-2xl font-semibold text-fg">{fmtPct(r.v)}</p>
                <p className="text-xs text-muted">{r.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-5">
            <BarList
              rows={d.pipeline.rows.map((r) => ({ label: r.status[0]!.toUpperCase() + r.status.slice(1), count: r.enquiries, signups: r.signups }))}
              valueLabel="Enquiries"
              extras={[{ key: "signups", label: "LARA AI" }]}
            />
          </div>
        </Card>

        <Card title="Where leads come from" subtitle="First visit of each lead (newsletter excluded)">
          <BarList
            rows={d.acquisition.channels}
            valueLabel="Leads"
            extras={[
              { key: "enquiries", label: "Enquiries" },
              { key: "signups", label: "LARA AI" },
              { key: "won", label: "Won" },
            ]}
            empty="No leads in this period yet."
          />
        </Card>
      </div>

      {/* Google Ads */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Google Ads" subtitle="Leads whose first visit came from an ad">
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              { label: "Leads", v: d.acquisition.googleAds.leads },
              { label: "Won", v: d.acquisition.googleAds.won },
              { label: "With click ID", v: d.acquisition.googleAds.withClickId },
            ].map((r) => (
              <div key={r.label} className="rounded-xl bg-section-tint px-2 py-3">
                <dd className="font-display text-2xl font-semibold text-fg">{fmtInt(r.v)}</dd>
                <dt className="text-xs text-muted">{r.label}</dt>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            For campaign and keyword names, add this in Google Ads → Admin → Account settings → Tracking → Final URL suffix:
            <code className="mt-1 block break-all rounded bg-section-tint px-2 py-1 text-[11px] text-fg">utm_source=google&amp;utm_medium=cpc&amp;utm_campaign={"{campaignid}"}&amp;utm_term={"{keyword}"}</code>
            Export leads (with click IDs) from Leads → Export CSV to upload won clients to Google Ads as conversions.
          </p>
        </Card>
        <Card title="Campaigns" subtitle="utm_campaign">
          <BarList rows={d.acquisition.campaigns} valueLabel="Leads" extras={[{ key: "won", label: "Won" }]} empty="No tagged campaigns yet." />
        </Card>
        <Card title="Keywords" subtitle="utm_term">
          <BarList rows={d.acquisition.keywords} valueLabel="Leads" extras={[{ key: "won", label: "Won" }]} empty="No keywords yet — add the Final URL suffix." />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Landing pages" subtitle="Page where each lead first arrived">
          <BarList rows={d.acquisition.landingPages} valueLabel="Leads" extras={[{ key: "won", label: "Won" }]} />
        </Card>
        <Card title="Referring sites" subtitle="Other websites that sent leads">
          <BarList rows={d.acquisition.referrers} valueLabel="Leads" extras={[{ key: "won", label: "Won" }]} empty="No referring sites in this period." />
        </Card>
      </div>

      {/* What enquirers want */}
      <SectionTitle id="enquiries" note="From the contact form, roadmap requests and the assistant.">
        What enquirers ask for
      </SectionTitle>
      <div className="grid gap-4 md:grid-cols-2">
        {d.breakdowns.map((b) => (
          <Card key={b.title} title={b.title}>
            <BarList rows={b.rows} valueLabel="Enquiries" extras={[{ key: "won", label: "Won" }]} />
          </Card>
        ))}
      </div>

      {/* LARA AI */}
      <SectionTitle id="lara-ai" note="Members and tool usage. Only the tool, time and outcome are recorded — never what members type.">
        LARA AI
      </SectionTitle>
      {!d.laraAi.available ? (
        <Note>LARA AI figures appear once Supabase service access and the 0002/0003 migrations are set up.</Note>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: "Members (all time)", v: d.laraAi.membersTotal === null ? "—" : fmtInt(d.laraAi.membersTotal) },
              { label: `New sign-ups`, v: fmtInt(d.laraAi.signups) },
              { label: "Active members", v: fmtInt(d.laraAi.activeMembers), hint: "Used a tool in this period" },
              { label: "Newsletter opt-in", v: fmtPct(d.laraAi.newsletterRate) },
            ].map((t) => (
              <div key={t.label} className="rounded-2xl border border-line bg-white p-4 sm:p-5" title={t.hint}>
                <p className="text-sm text-muted">{t.label}</p>
                <p className="mt-1.5 font-display text-3xl font-semibold text-fg">{t.v}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title="Sign-up funnel" subtitle="Where new accounts drop off">
              {d.laraAi.funnel ? <BarList rows={d.laraAi.funnel} valueLabel="People" /> : <p className="text-sm text-muted">Account data isn&apos;t available.</p>}
              <div className="mt-5">
                <p className="mb-2 text-sm font-medium text-fg">Sign-up method</p>
                <SegmentedBar rows={d.laraAi.byMethod} />
              </div>
            </Card>
            <Card title="Most used tools" subtitle={`${fmtInt(d.laraAi.generations)} successful results · ${fmtPct(d.laraAi.errorRate)} errors`}>
              <BarList rows={renameTools(d.laraAi.byTool)} valueLabel="Uses" extras={[{ key: "errors", label: "Errors" }]} empty="No tool use in this period yet." />
              {d.laraAi.byOutcome.some((o) => o.label !== "ok") && (
                <div className="mt-5">
                  <p className="mb-2 text-sm font-medium text-fg">Outcomes</p>
                  <BarList rows={d.laraAi.byOutcome.map((o) => ({ ...o, label: OUTCOME_NAMES[o.label] ?? o.label }))} valueLabel="Requests" />
                </div>
              )}
            </Card>
          </div>
          <Card
            title="Latest sign-ups"
            subtitle="Newest LARA AI members"
            className="mt-4"
            action={
              <Link href="/admin/members" className="text-sm font-semibold text-accent hover:underline">
                View all members →
              </Link>
            }
          >
            {latest && latest.length ? (
              <ul className="divide-y divide-line">
                {latest.map((m, i) => (
                  <li key={`${m.created_at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <span>
                      <span className="font-medium text-fg">{m.full_name}</span>
                      {m.business_name && <span className="text-muted"> · {m.business_name}</span>}
                    </span>
                    <span className="flex items-center gap-3 text-xs text-muted">
                      {m.newsletter && <span className="rounded-full bg-fresh/15 px-2 py-0.5 font-semibold text-[#0b6b58]">Newsletter</span>}
                      <span>{m.signup_method === "google" ? "Google" : "Email"}</span>
                      <span className="whitespace-nowrap">{formatDate(m.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No members yet.</p>
            )}
          </Card>
          <Card title="Generations per day" className="mt-4">
            <ColumnChart label="LARA AI generations per day" series={[{ name: "Generations", color: VIZ.series[0] }]} buckets={d.laraAi.daily.map((x) => ({ label: x.label, values: [x.generations] }))} height={180} />
          </Card>
        </>
      )}

      {/* AI cost */}
      <SectionTitle id="ai-cost" note="Estimated at Gemini's paid prices. On the free tier (no billing) the real cost is ₹0.">
        AI cost &amp; limits
      </SectionTitle>
      {!d.ai.available ? (
        <Note>AI usage figures appear once Supabase service access and the 0003 migration are set up.</Note>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Spend">
            <p className="font-display text-4xl font-semibold text-fg">{fmtUsd(d.ai.costUsd)}</p>
            <p className="mt-1 text-sm text-muted">{d.range.label.toLowerCase()}</p>
            <dl className="mt-5 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Per result</dt>
                <dd className="tabular-nums text-fg">{fmtUsd(d.ai.costPerGeneration)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Input tokens</dt>
                <dd className="tabular-nums text-fg">{fmtInt(d.ai.inputTokens)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Output tokens</dt>
                <dd className="tabular-nums text-fg">{fmtInt(d.ai.outputTokens)}</dd>
              </div>
            </dl>
          </Card>
          <Card title="Today vs daily limits" subtitle="Shared by all members; resets at midnight IST">
            <div className="space-y-5">
              <Meter label="Generations" value={d.ai.today.generations} max={d.ai.limits.dailyLimit} />
              <Meter label="Estimated spend" value={d.ai.today.costUsd} max={d.ai.limits.dailyBudgetUsd} format={fmtUsd} />
            </div>
            <p className="mt-4 text-xs text-muted">Each member can use up to {fmtInt(d.ai.limits.perMemberDaily)} generations a day. Change limits with the AI_TOOLS_* settings.</p>
          </Card>
          <Card title="Spend by tool">
            <BarList rows={renameTools(d.ai.byTool)} valueLabel="Requests" extras={[{ key: "costUsd", label: "Cost", format: fmtUsd }]} empty="No usage yet." />
          </Card>
        </div>
      )}

      {/* Traffic */}
      <SectionTitle id="traffic" note="Visitors, pages and search terms live in Google's tools.">
        Website traffic
      </SectionTitle>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          { title: "Google Analytics", body: "Visitors, top pages, devices and the conversion events the site sends (leads, sign-ups, tool use).", href: "https://analytics.google.com/" },
          { title: "Search Console", body: "Which Google searches show your site, clicks, positions and indexing problems.", href: "https://search.google.com/search-console" },
          { title: "Google Ads", body: "Spend, clicks and cost per click. Compare with the leads and won clients above.", href: "https://ads.google.com/" },
        ].map((t) => (
          <a key={t.title} href={t.href} target="_blank" rel="noopener noreferrer" className="group rounded-2xl border border-line bg-white p-5 transition-colors hover:border-accent">
            <p className="flex items-center justify-between font-semibold text-fg">
              {t.title} <ArrowUpRight aria-hidden className="size-4 text-muted group-hover:text-accent" />
            </p>
            <p className="mt-1.5 text-sm text-body">{t.body}</p>
          </a>
        ))}
      </div>

      <p className="mt-10 text-xs text-muted">
        Need the raw data? <Link href="/admin/leads" className="text-accent hover:underline">Leads</Link> and{" "}
        <Link href="/admin/members" className="text-accent hover:underline">Members</Link> both export to CSV; usage is in your Supabase tables.
      </p>
    </>
  );
}
