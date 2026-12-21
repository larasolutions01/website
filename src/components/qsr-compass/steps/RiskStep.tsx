"use client";

import { CheckCircle2, CircleDashed, Download, OctagonX, ShieldAlert, ShieldCheck, TriangleAlert, XCircle } from "lucide-react";
import { checklistText, VERDICT_LABEL, type CheckState, type Gate, type Verdict } from "@/lib/qsr-compass/nogo";
import { FORMATS, FORMAT_ORDER } from "@/lib/qsr-compass/options";
import type { Execution, FormatId } from "@/lib/qsr-compass/types";
import { cn } from "@/lib/utils";
import type { StepProps } from "./ProfileStep";
import { Badge, Card, CheckField, NumField, SelectField, StepHeader, type Tone } from "../ui";

export const verdictTone: Record<Verdict, Tone> = { proceed: "good", evidence: "warn", high_risk: "bad", blocked: "bad" };
const gateTone: Record<Gate["status"], Tone> = { pass: "good", warn: "warn", missing: "warn", fail: "bad", blocked: "bad" };
const gateText: Record<Gate["status"], string> = { pass: "Passed", warn: "Passed with cautions", missing: "Evidence missing", fail: "Failed", blocked: "Blocked" };

export function StateIcon({ s, critical }: { s: CheckState; critical?: boolean }) {
  if (s === "pass") return <CheckCircle2 aria-label="Passed" className="size-4 shrink-0 text-success" />;
  if (s === "warn") return <TriangleAlert aria-label="Caution" className="size-4 shrink-0 text-[#b77900]" />;
  if (s === "missing") return <CircleDashed aria-label="Missing" className="size-4 shrink-0 text-[#b77900]" />;
  return critical ? <OctagonX aria-label="Critical failure" className="size-4 shrink-0 text-danger" /> : <XCircle aria-label="Failed" className="size-4 shrink-0 text-danger" />;
}

export function download(name: string, text: string, type = "text/plain") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function VerdictBanner({ verdict, headline, reasons }: { verdict: Verdict; headline: string; reasons: string[] }) {
  const Icon = verdict === "proceed" ? ShieldCheck : verdict === "evidence" ? CircleDashed : verdict === "high_risk" ? ShieldAlert : OctagonX;
  const cls = verdict === "proceed" ? "border-success/40 bg-success/[0.07]" : verdict === "evidence" ? "border-[#fab219]/60 bg-[#fab219]/[0.09]" : "border-danger/40 bg-danger/[0.07]";
  const ic = verdict === "proceed" ? "text-success" : verdict === "evidence" ? "text-[#a86a00]" : "text-danger";
  return (
    <div className={cn("rounded-2xl border p-5 sm:p-6", cls)}>
      <div className="flex items-start gap-3">
        <Icon aria-hidden className={cn("mt-0.5 size-7 shrink-0", ic)} />
        <div className="min-w-0">
          <p className={cn("font-display text-xl font-bold uppercase tracking-wide sm:text-2xl", ic)}>{VERDICT_LABEL[verdict]}</p>
          <p className="mt-1 text-fg">{headline}</p>
          {reasons.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-body">
              {reasons.slice(0, 6).map((x) => (
                <li key={x}>• {x}</li>
              ))}
              {reasons.length > 6 && <li className="text-muted">…and {reasons.length - 6} more below.</li>}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export function RiskStep({ a, r, update }: StepProps) {
  const e = a.execution;
  const ng = r.nogo;
  const setE = <K extends keyof Execution>(k: K) => (v: Execution[K]) => update((d) => void (d.execution[k] = v));
  return (
    <div>
      <StepHeader
        n={5}
        title="Evaluate risks and evidence"
        intro="The No-Go Engine runs four independent gates and is willing to say stop. It explains every status with the facts you entered. It supports your decision — it doesn't approve an investment or give legal or regulatory clearance."
      />

      <Card title="What to check" className="mb-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Candidate site"
            value={a.focusSiteId || "__best"}
            options={[["__best", `Best-supported site${r.best ? ` (${r.best.name})` : ""}`], ...a.sites.map((s) => [s.id, s.name || "Untitled site"] as [string, string])]}
            onChange={(v) => update((d) => void (d.focusSiteId = v === "__best" ? "" : v))}
          />
          <SelectField
            label="Outlet format"
            value={a.focusFormat || "__site"}
            options={[["__site", `The site's own format (${FORMATS[r.focusFormat].name})`], ...FORMAT_ORDER.map((f) => [f, FORMATS[f].name] as [string, string])]}
            onChange={(v) => update((d) => void (d.focusFormat = v === "__site" ? "" : (v as FormatId)))}
          />
        </div>
        <p className="mt-2 text-xs text-muted">Gate 2 uses the financial model from step 4 — use “Use this site&apos;s figures” there if it should match this site.</p>
      </Card>

      <Card title="Execution readiness" subtitle="Answer for your actual plan. “Not checked” counts as missing evidence." className="mb-5">
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <NumField label="Minutes to prepare a typical order" value={e.serviceMinutes} onChange={setE("serviceMinutes")} />
          <NumField label="Orders the kitchen can make in its busiest hour" value={e.peakCapacityPerHour} onChange={setE("peakCapacityPerHour")} />
          <NumField label="Share of daily orders in the busiest hour" suffix="%" max={100} value={e.peakSharePct} onChange={setE("peakSharePct")} />
        </div>
        <CheckField label="Kitchen trial run with the real menu" value={e.kitchenTrial} onChange={setE("kitchenTrial")} />
        <CheckField label="Staffing plan for each daypart, hiring started" value={e.staffingPlan} onChange={setE("staffingPlan")} />
        <CheckField label="Suppliers agreed, with a backup for key items" value={e.suppliers} onChange={setE("suppliers")} />
        {(a.profile.channels.includes("aggregator") || a.profile.channels.includes("direct_delivery")) && <CheckField label="Delivery set-up (aggregator onboarding or riders)" value={e.deliveryOps} onChange={setE("deliveryOps")} />}
        <CheckField label="Operating hours decided" value={e.hoursDefined} onChange={setE("hoursDefined")} />
        <CheckField label="Funding confirmed (savings, loan or investors)" value={e.fundingConfirmed} onChange={setE("fundingConfirmed")} />
      </Card>

      <VerdictBanner verdict={ng.verdict} headline={ng.headline} reasons={ng.reasons} />

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {ng.gates.map((g) => (
          <Card key={g.id} title={g.name} action={<Badge tone={gateTone[g.status]}>{gateText[g.status]}</Badge>}>
            <ul className="space-y-2.5">
              {g.checks.map((c) => (
                <li key={c.label} className="flex gap-2.5 text-sm">
                  <StateIcon s={c.state} critical={c.critical} />
                  <div className="min-w-0">
                    <p className="font-medium text-fg">
                      {c.label}
                      {c.optional && <span className="ml-1 text-xs font-normal text-muted">(optional)</span>}
                    </p>
                    <p className="text-body">{c.detail}</p>
                    {c.state !== "pass" && c.action && <p className="mt-0.5 text-xs text-electric-deep">→ {c.action}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => download(`qsr-compass-checklist-${new Date().toISOString().slice(0, 10)}.txt`, checklistText(ng, a.profile.businessName, r.date))}
          className="inline-flex items-center gap-2 rounded-lg bg-electric px-4 py-2.5 text-sm font-semibold text-white hover:bg-electric-deep"
        >
          <Download aria-hidden className="size-4" /> Download unresolved-issues checklist
        </button>
        <span className="text-sm text-muted">{ng.unresolved.length} open item{ng.unresolved.length === 1 ? "" : "s"}</span>
      </div>
    </div>
  );
}
