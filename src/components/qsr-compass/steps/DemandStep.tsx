"use client";

import { useState } from "react";
import { FlaskConical, Plus, Trash2 } from "lucide-react";
import { emptyExperiment } from "@/lib/qsr-compass/defaults";
import { sampleSizeForShare, TARGET_ON } from "@/lib/qsr-compass/demand";
import { EXPERIMENTS, EXPERIMENT_ORDER, OBJECTIVES } from "@/lib/qsr-compass/options";
import type { Experiment, ExperimentType } from "@/lib/qsr-compass/types";
import { cn } from "@/lib/utils";
import type { StepProps } from "./ProfileStep";
import { Badge, Callout, Card, Chips, NumField, SelectField, Segmented, Stat, StepHeader, TextField, inr, signedInr } from "../ui";

function ExperimentCard({ e, idx, a, r, update }: { e: Experiment; idx: number } & Pick<StepProps, "a" | "r" | "update">) {
  const res = r.demand.results.find((x) => x.id === e.id);
  const set = <K extends keyof Experiment>(k: K) => (v: Experiment[K]) => update((d) => void (d.experiments[idx]![k] = v));
  const info = EXPERIMENTS[e.type];
  return (
    <Card
      title={info.name}
      subtitle={info.what}
      action={
        <button type="button" aria-label={`Remove ${info.name}`} onClick={() => update((d) => void d.experiments.splice(idx, 1))} className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger">
          <Trash2 aria-hidden className="size-4" />
        </button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField label="Location" value={e.siteId || "—"} options={[["—", "Any / not site-specific"], ...a.sites.map((s) => [s.id, s.name || "Untitled site"] as [string, string])]} onChange={(v) => set("siteId")(v === "—" ? "" : v)} />
        <TextField label="Target audience" value={e.audience} onChange={set("audience")} />
        <TextField label="Success metric" value={e.metric} onChange={set("metric")} />
        <TextField className="sm:col-span-2 lg:col-span-3" label="Hypothesis" hint="what would make you more confident" multiline value={e.hypothesis} onChange={set("hypothesis")} />
        <NumField label="Test budget" prefix="₹" value={e.budget} onChange={set("budget")} />
        <NumField label="Duration" suffix="days" value={e.durationDays} onChange={set("durationDays")} />
        <NumField label={`Target (${TARGET_ON[e.type] === "purchases" ? "paid purchases" : info.interestLabel.toLowerCase()})`} value={e.target} onChange={set("target")} />
        {e.type === "survey" && <NumField label="Sample size" hint="responses" value={e.sampleSize} onChange={set("sampleSize")} />}
      </div>
      <div className="mt-4">
        <Segmented
          size="sm"
          label="Status"
          value={e.status}
          options={[
            ["planned", "Planned"],
            ["running", "Running"],
            ["done", "Done"],
          ]}
          onChange={set("status")}
        />
      </div>
      {e.status !== "planned" && (
        <div className="mt-4 rounded-xl border border-line bg-section-tint/50 p-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Results you recorded</p>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <NumField label={info.interestLabel} hint="interest only" value={e.interest} onChange={set("interest")} />
            <NumField label="Qualified enquiries" value={e.enquiries} onChange={set("enquiries")} />
            <NumField label="Paid purchases" value={e.purchases} onChange={set("purchases")} />
            <NumField label="Revenue from purchases" prefix="₹" value={e.revenue} onChange={set("revenue")} />
            <NumField label="Actual spend" prefix="₹" value={e.spend} onChange={set("spend")} />
          </div>
          <TextField className="mt-3" label="Customer feedback" multiline maxLength={800} value={e.feedback} onChange={set("feedback")} />
          {res && res.hasResults && (
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <Badge tone={res.signal === "purchases" ? "good" : res.signal === "interest_only" ? "warn" : "muted"}>{res.signal === "purchases" ? "Real purchases" : res.signal === "interest_only" ? "Interest only — not demand yet" : "No signal"}</Badge>
              {res.targetMet !== null && <Badge tone={res.targetMet ? "good" : "bad"}>{res.targetMet ? "Target met" : "Target missed"}</Badge>}
              {res.conversionPct !== null && <Badge tone="info">Conversion {res.conversionPct.toFixed(0)}%</Badge>}
              {res.cac !== null && <Badge tone="info">Cost per buyer {inr(res.cac)}</Badge>}
              {res.avgTicket !== null && <Badge tone="info">Avg ticket {inr(res.avgTicket)}</Badge>}
              {res.contributionAfterCost !== null && <Badge tone={res.contributionAfterCost >= 0 ? "good" : "warn"}>After test cost {signedInr(res.contributionAfterCost)}</Badge>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export function DemandStep({ a, r, update }: StepProps) {
  const [type, setType] = useState<ExperimentType>("popup");
  const [margin, setMargin] = useState(10);
  const d = r.demand;
  const t = r.traction;
  const focusSite = a.traction.siteId || r.focusSiteId;
  const n = sampleSizeForShare(margin);
  return (
    <div>
      <StepHeader
        n={6}
        title="Build your demand validation plan"
        intro="Gather real customer evidence before committing capital, then plan the first 30 days. DemandProof keeps interest (views, clicks, “I'd buy”) separate from paid purchases — only purchases count as demand."
      />

      <Card title="DemandProof — experiments" subtitle="Plan tests now; record results as you run them. No ad-platform connection is needed." className="mb-5">
        <div className="flex flex-wrap items-end gap-3">
          <SelectField label="Add an experiment" className="min-w-[16rem]" value={type} options={EXPERIMENT_ORDER.map((x) => [x, EXPERIMENTS[x].name] as [ExperimentType, string])} onChange={setType} />
          <button
            type="button"
            disabled={a.experiments.length >= 12}
            onClick={() => update((x) => void x.experiments.push(emptyExperiment(type, focusSite)))}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-electric px-4 text-sm font-semibold text-white hover:bg-electric-deep disabled:opacity-50"
          >
            <Plus aria-hidden className="size-4" /> Add
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">{EXPERIMENTS[type].what}</p>
      </Card>

      {a.experiments.length === 0 ? (
        <Callout tone="info" className="mb-5">
          No experiments yet. Start with one that takes real money — a permitted pop-up, pre-orders or a menu trial — plus a footfall count at your best site.
        </Callout>
      ) : (
        <div className="mb-5 space-y-4">
          {a.experiments.map((e, i) => (
            <ExperimentCard key={e.id} e={e} idx={i} a={a} r={r} update={update} />
          ))}
        </div>
      )}

      <div className="mb-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card title="Validation dashboard">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Experiments" value={`${d.withResults} / ${d.planned}`} note="with results / planned" />
            <Stat label="Test budget" value={inr(d.plannedBudget)} note={`${inr(d.totalSpend)} spent so far`} />
            <Stat label="Paid purchases" value={d.purchases} tone={d.purchases > 0 ? "good" : undefined} note="real demand signal" />
            <Stat label="Interest signals" value={d.interest} note="not the same as purchases" />
          </div>
          {d.results.some((x) => x.hasResults) && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    {["Experiment", "Interest", "Enquiries", "Purchases", "Conversion", "Cost / buyer", "After test cost"].map((h) => (
                      <th key={h} className="py-2 pr-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.results
                    .filter((x) => x.hasResults)
                    .map((x) => (
                      <tr key={x.id} className="border-b border-line last:border-0">
                        <td className="py-2 pr-3 font-medium text-fg">{x.name}</td>
                        <td className="py-2 pr-3">{x.interest}</td>
                        <td className="py-2 pr-3">{x.enquiries}</td>
                        <td className={cn("py-2 pr-3 font-semibold", x.purchases > 0 ? "text-success" : "text-body")}>{x.purchases}</td>
                        <td className="py-2 pr-3">{x.conversionPct === null ? "—" : `${x.conversionPct.toFixed(0)}%`}</td>
                        <td className="py-2 pr-3">{x.cac === null ? "—" : inr(x.cac)}</td>
                        <td className="py-2 pr-3">{x.contributionAfterCost === null ? "—" : signedInr(x.contributionAfterCost)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          {d.missedTargets.length > 0 && <Callout tone="warn" className="mt-4">Missed their target: {d.missedTargets.join(", ")}. Find out why before investing more.</Callout>}
          <p className="mt-3 text-xs text-muted">“After test cost” = paid purchases × contribution per order (step 4) − what the test cost.</p>
        </Card>
        <Card title="Survey sample size">
          <p className="text-sm text-body">Responses needed to estimate a share (like “would buy”) within ± your margin, at 95% confidence.</p>
          <div className="mt-3">
            <Segmented
              size="sm"
              label="Margin of error"
              value={String(margin) as "5" | "10" | "15"}
              options={[
                ["5", "±5%"],
                ["10", "±10%"],
                ["15", "±15%"],
              ]}
              onChange={(v) => setMargin(Number(v))}
            />
          </div>
          <p className="mt-3 font-display text-3xl font-semibold text-fg">{n} responses</p>
          <p className="mt-1 text-xs text-muted">Only count people who match your target customers. Smaller samples still help, but treat them as directional.</p>
        </Card>
      </div>

      <Card title="TractionLoop — your 30-day launch plan" subtitle="Rule-based tactics chosen for your customers, channels and goals. Budgets are tied to what each order earns.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label="Location" value={a.traction.siteId || "__focus"} options={[["__focus", "Site checked in step 5"], ...a.sites.map((s) => [s.id, s.name || "Untitled site"] as [string, string])]} onChange={(v) => update((x) => void (x.traction.siteId = v === "__focus" ? "" : v))} />
          <NumField label="Launch marketing budget" prefix="₹" value={a.traction.budget} onChange={(v) => update((x) => void (x.traction.budget = v))} />
          <NumField label="Orders per new customer" hint="first 90 days (assumption)" value={a.traction.ordersPerCustomer90} onChange={(v) => update((x) => void (x.traction.ordersPerCustomer90 = v))} />
          <div>
            <label htmlFor="qsr-opening" className="mb-1 block text-xs font-medium text-body">
              Opening date <span className="font-normal text-muted">· if known</span>
            </label>
            <input id="qsr-opening" type="date" value={a.traction.openingDate} onChange={(e) => update((x) => void (x.traction.openingDate = e.target.value))} className="w-full rounded-lg border border-line-strong bg-white px-3 py-2 text-sm text-fg" />
          </div>
        </div>
        <div className="mt-4">
          <Chips label="Business objectives" value={a.traction.objectives} options={OBJECTIVES} onChange={(v) => update((x) => void (x.traction.objectives = v))} />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Contribution per order" value={inr(t.contributionPerOrder)} note="from step 4" />
          <Stat label="Affordable cost per customer" value={t.affordableCac === null ? "—" : inr(t.affordableCac)} note="contribution × orders in 90 days" />
          <Stat label="Target cost per customer" value={t.targetCac === null ? "—" : inr(t.targetCac)} note="half the affordable limit, leaving profit" />
          <Stat
            label="New-customer goal"
            value={t.customerGoal === null ? "—" : t.customerGoal.toLocaleString("en-IN")}
            note={t.breakEvenCustomers !== null ? `${t.breakEvenCustomers} just to earn the budget back` : undefined}
          />
        </div>
        {t.contributionAfterMarketing !== null && (
          <p className="mt-3 text-sm text-body">
            If the goal is met, those customers would leave about <strong className="text-fg">{signedInr(t.contributionAfterMarketing)}</strong> of contribution after the {inr(t.budget)} budget over 90 days — a target to measure against, not a prediction.
          </p>
        )}
        {t.warnings.map((w) => (
          <Callout key={w} tone="warn" className="mt-3">
            {w}
          </Callout>
        ))}

        <ol className="mt-5 grid gap-4 lg:grid-cols-2">
          {t.weeks.map((w) => (
            <li key={w.week} className="rounded-xl border border-line p-4">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-display font-semibold text-fg">{w.title}</p>
                <span className="text-sm tabular-nums text-body">{inr(w.budget)}</span>
              </div>
              <ul className="mt-3 space-y-3">
                {w.tactics.map((x) => (
                  <li key={x.id} className="text-sm">
                    <p className="flex items-center justify-between gap-2 font-medium text-fg">
                      <span className="flex items-center gap-1.5">
                        <FlaskConical aria-hidden className="size-3.5 text-electric" />
                        {x.name}
                      </span>
                      <span className="text-xs tabular-nums text-muted">{x.paid ? inr(x.budget) : "No cost"}</span>
                    </p>
                    <p className="mt-0.5 text-body">{x.how}</p>
                    <p className="mt-0.5 text-xs text-electric-deep">Measure: {x.measure}</p>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <div className="mt-5 rounded-xl bg-section-tint p-4 text-sm">
          <p className="font-semibold text-fg">Repeat-purchase indicators to track</p>
          <ul className="mt-2 grid gap-1 text-body sm:grid-cols-2">
            {t.indicators.map((x) => (
              <li key={x}>• {x}</li>
            ))}
          </ul>
        </div>
      </Card>
    </div>
  );
}
