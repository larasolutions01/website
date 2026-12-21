"use client";

import { Download, FileJson, Loader2, MapPin, Store, CalendarDays, UtensilsCrossed } from "lucide-react";
import { DISCLAIMER, consultSummary } from "@/lib/qsr-compass/report";
import { FIT_STATUS_LABEL } from "@/lib/qsr-compass/formats";
import { EXPERIMENTS, FORMATS } from "@/lib/qsr-compass/options";
import { SCENARIO_LABEL, type ScenarioKey } from "@/lib/qsr-compass/finance";
import { SAMPLE_NOTICE } from "@/lib/qsr-compass/sample";
import { cn } from "@/lib/utils";
import type { StepProps } from "./ProfileStep";
import { Badge, Callout, Card, StepHeader, inr, lakh, signedInr, SERIES } from "../ui";
import { ColumnChart } from "../charts";
import { VerdictBanner, StateIcon } from "./RiskStep";
import { fitTone, beText } from "./FormatStep";
import { siteBadge } from "./SitesStep";
import { ConsultForm } from "../ConsultForm";

const PRIORITY: Record<string, { label: string; cls: string }> = {
  critical: { label: "Critical", cls: "bg-danger text-white" },
  high: { label: "High", cls: "bg-danger/12 text-[#a1262a]" },
  evidence: { label: "Evidence", cls: "bg-[#fab219]/20 text-[#7a4f00]" },
  plan: { label: "Plan", cls: "bg-electric/10 text-electric-deep" },
};

export function ReportStep({ a, r, go, onPdf, onExport, pdfBusy }: StepProps & { onPdf: () => void; onExport: () => void; pdfBusy: boolean }) {
  const fin = r.finance;
  const keys: ScenarioKey[] = ["conservative", "base", "optimistic"];
  return (
    <div>
      <StepHeader n={7} title="Your QSR Decision Report" intro="Everything below is calculated from your inputs. Download it as a PDF, or export the analysis as a file you can import later." />

      <div className="overflow-hidden rounded-3xl border border-line bg-white shadow-[0_20px_60px_-30px_rgba(8,20,39,0.35)]">
        <div className="bg-gradient-to-br from-[#081427] via-[#0d2150] to-[#1a3c9a] px-6 py-7 text-white sm:px-8">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-aqua">LARA QSR Compass</p>
          <h3 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">Your QSR Expansion Intelligence Report</h3>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/80">
            <li className="inline-flex items-center gap-1.5">
              <Store aria-hidden className="size-4" /> {r.businessName || "Your QSR"}
            </li>
            <li className="inline-flex items-center gap-1.5">
              <UtensilsCrossed aria-hidden className="size-4" /> {r.category}
            </li>
            {r.city && (
              <li className="inline-flex items-center gap-1.5">
                <MapPin aria-hidden className="size-4" /> {r.city}
              </li>
            )}
            <li className="inline-flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-4" /> {r.date}
            </li>
          </ul>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={onPdf} disabled={pdfBusy} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#081427] hover:bg-white/90 disabled:opacity-70">
              {pdfBusy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />} Download PDF report
            </button>
            <button type="button" onClick={onExport} className="inline-flex items-center gap-2 rounded-full border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">
              <FileJson aria-hidden className="size-4" /> Export analysis (JSON)
            </button>
          </div>
        </div>

        <div className="space-y-8 p-5 sm:p-8">
          {a.sample && <Callout tone="warn">{SAMPLE_NOTICE}</Callout>}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {r.kpis.map((k, i) => (
              <div key={k.label} className={cn("rounded-xl border border-line bg-[#f7f9fd] p-4", i === 5 && "col-span-2")}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{k.label}</p>
                <p className="mt-1 font-display text-lg font-semibold leading-snug text-fg">{k.value}</p>
                <p className="mt-1 line-clamp-3 text-xs text-body">{k.note}</p>
              </div>
            ))}
          </div>

          <section aria-labelledby="rep-1">
            <h4 id="rep-1" className="font-display text-lg font-semibold text-fg">
              1. Executive summary
            </h4>
            <div className="mt-2 space-y-2 text-body">
              {r.summary.map((s) => (
                <p key={s}>{s}</p>
              ))}
            </div>
          </section>

          <section aria-labelledby="rep-2">
            <h4 id="rep-2" className="font-display text-lg font-semibold text-fg">
              2. FormatFit comparison
            </h4>
            <div className="mt-3 grid gap-2">
              {r.formats.map((f) => (
                <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-2.5 text-sm">
                  <span className="font-medium text-fg">{f.name}</span>
                  <span className="flex flex-wrap items-center gap-3 text-xs text-body">
                    <span>Break-even {beText(f)}/day</span>
                    <span>Result {signedInr(f.monthlyResult)}</span>
                    <Badge tone={fitTone(f.status)}>{FIT_STATUS_LABEL[f.status]}</Badge>
                  </span>
                </div>
              ))}
            </div>
            {r.preferred && <p className="mt-2 text-sm text-body">Why {r.preferred.name}: {r.preferred.reasons.join(" ")}</p>}
            <button type="button" onClick={() => go(1)} className="mt-1 text-sm text-electric hover:underline">
              Edit format assumptions
            </button>
          </section>

          <section aria-labelledby="rep-3">
            <h4 id="rep-3" className="font-display text-lg font-semibold text-fg">
              3. Location comparison
            </h4>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              {r.sites.map((s) => (
                <div key={s.id} className="rounded-xl border border-line p-4 text-sm">
                  <p className="font-semibold text-fg">{s.name}</p>
                  <p className="mt-1">
                    <Badge tone={s.blocked ? "bad" : s.band === "strong" ? "good" : s.band === "promising" ? "info" : "warn"}>{siteBadge(s)}</Badge>
                  </p>
                  <p className="mt-2 text-body">{s.recommendation}</p>
                  <p className="mt-2 text-xs text-muted">
                    {FORMATS[a.sites.find((x) => x.id === s.id)?.format ?? "high_street"].name} · rent {s.rentRatioPct === null ? "—" : `${s.rentRatioPct.toFixed(1)}% of sales`} · evidence {s.completeness}%
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="rep-4">
            <h4 id="rep-4" className="font-display text-lg font-semibold text-fg">
              4. Financial feasibility
            </h4>
            {fin.ok ? (
              <div className="mt-3 grid gap-5 lg:grid-cols-2">
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  {[
                    ["Contribution / order", inr(fin.contributionPerOrder)],
                    ["Break-even", fin.breakEven.kind === "orders" ? `${Math.ceil(fin.breakEven.perDay)} orders/day` : fin.breakEven.kind === "zero" ? "0 orders/day" : "Not reachable"],
                    ["Monthly operating result", signedInr(fin.operatingResult)],
                    ["Cash needed to open", lakh(fin.investment.totalCash)],
                    ["Payback incl. ramp-up", fin.paybackWithRampMonths === null ? "Over 5 years" : `${fin.paybackWithRampMonths} months`],
                    ["Most sensitive to", r.sensitivity.tornado[0]?.label ?? "—"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-section-tint/60 p-3">
                      <dt className="text-xs text-muted">{k}</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-fg">{v}</dd>
                    </div>
                  ))}
                </dl>
                <ColumnChart ariaLabel="Monthly result by scenario" height={200} categories={keys.map((k) => SCENARIO_LABEL[k])} series={[{ name: "Monthly result", color: SERIES[0], values: keys.map((k) => (r.scenarios[k].ok ? r.scenarios[k].operatingResult : null)) }]} />
              </div>
            ) : (
              <Callout tone="warn" className="mt-3">
                Incomplete — missing {fin.missing.join(", ")}.{" "}
                <button type="button" onClick={() => go(3)} className="font-semibold text-electric hover:underline">
                  Complete step 4
                </button>
              </Callout>
            )}
          </section>

          <section aria-labelledby="rep-5">
            <h4 id="rep-5" className="mb-3 font-display text-lg font-semibold text-fg">
              5. No-Go Engine
            </h4>
            <VerdictBanner verdict={r.nogo.verdict} headline={r.nogo.headline} reasons={r.nogo.reasons} />
          </section>

          <section aria-labelledby="rep-6">
            <h4 id="rep-6" className="font-display text-lg font-semibold text-fg">
              6. Demand validation plan
            </h4>
            {a.experiments.length ? (
              <ul className="mt-3 space-y-2 text-sm">
                {a.experiments.map((e) => {
                  const res = r.demand.results.find((x) => x.id === e.id)!;
                  return (
                    <li key={e.id} className="rounded-xl border border-line px-4 py-2.5">
                      <p className="flex flex-wrap items-center justify-between gap-2 font-medium text-fg">
                        {EXPERIMENTS[e.type].name}
                        <Badge tone={res.signal === "purchases" ? "good" : e.status === "planned" ? "muted" : "warn"}>{res.hasResults ? `${res.purchases} paid purchases` : e.status === "planned" ? "Planned" : "Running"}</Badge>
                      </p>
                      {e.hypothesis && <p className="mt-0.5 text-body">{e.hypothesis}</p>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-body">No experiments yet — add at least one that takes real money before signing a lease.</p>
            )}
          </section>

          <section aria-labelledby="rep-7">
            <h4 id="rep-7" className="font-display text-lg font-semibold text-fg">
              7. 30-day traction strategy
            </h4>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {r.traction.weeks.map((w) => (
                <div key={w.week} className="rounded-xl border border-line p-4 text-sm">
                  <p className="font-semibold text-fg">{w.title}</p>
                  <p className="text-xs tabular-nums text-muted">{inr(w.budget)}</p>
                  <ul className="mt-2 space-y-1 text-body">
                    {w.tactics.map((t) => (
                      <li key={t.id}>• {t.name}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {r.traction.targetCac !== null && (
              <p className="mt-2 text-sm text-body">
                Target cost per new customer {inr(r.traction.targetCac)} (affordable limit {inr(r.traction.affordableCac ?? NaN)}){r.traction.customerGoal ? ` · goal ${r.traction.customerGoal} new customers` : ""}.
              </p>
            )}
          </section>

          <section aria-labelledby="rep-8">
            <h4 id="rep-8" className="font-display text-lg font-semibold text-fg">
              8. Final next steps
            </h4>
            <ol className="mt-3 space-y-2">
              {r.nextSteps.map((s, i) => (
                <li key={`${i}-${s.text}`} className="flex items-start gap-3 text-sm">
                  <span className="mt-0.5 w-5 shrink-0 text-right font-semibold tabular-nums text-muted">{i + 1}.</span>
                  <span className={cn("mt-0.5 shrink-0 rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wide", PRIORITY[s.priority]!.cls)}>{PRIORITY[s.priority]!.label}</span>
                  <span className="text-fg">{s.text}</span>
                </li>
              ))}
            </ol>
          </section>

          <div className="rounded-xl bg-section-tint p-4 text-xs text-body">
            <p className="flex items-center gap-1.5 font-semibold text-fg">
              <StateIcon s="warn" /> Important
            </p>
            <p className="mt-1">{DISCLAIMER}</p>
          </div>
        </div>
      </div>

      <section id="qsr-consult" aria-labelledby="qsr-consult-title" className="mt-8 overflow-hidden rounded-3xl border border-line bg-white">
        <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="bg-gradient-to-br from-electric/[0.08] to-lavender/[0.10] p-6 sm:p-8">
            <h3 id="qsr-consult-title" className="font-display text-2xl font-semibold text-fg">
              Planning to Invest in a QSR? Validate Your Decision Before You Commit.
            </h3>
            <p className="mt-3 text-body">LARA Solutions can help you turn preliminary location analysis into an evidence-based feasibility study, local demand validation, and a customer growth strategy.</p>
            <p className="mt-4 text-sm text-muted">Optional and free to ask. Your analysis stays in your browser — nothing is sent unless you choose to include the short summary below.</p>
            <a href="/" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-electric hover:underline">
              Explore LARA Solutions →
            </a>
          </div>
          <div className="p-6 sm:p-8">
            <ConsultForm a={a} summary={consultSummary(r)} />
          </div>
        </div>
      </section>
    </div>
  );
}
