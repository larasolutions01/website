/**
 * The QSR Decision Report — every module's result in one object, shared by the
 * on-screen dashboard and the PDF so they always say the same thing.
 */
import { calculateFinance, scenarios, sensitivity, type FinanceResult, type ScenarioKey } from "./finance";
import { compareFormats, preferredFormat, type FormatResult } from "./formats";
import { bestSite, rankSites, type SiteResult } from "./sites";
import { analyzeDayparts } from "./dayparts";
import { summarizeDemand } from "./demand";
import { runNoGo, VERDICT_LABEL, type GateCheck, type NoGoResult } from "./nogo";
import { buildTraction, type TractionPlan } from "./traction";
import { CATEGORIES, FORMATS } from "./options";
import type { Analysis, FormatId } from "./types";

export const DISCLAIMER =
  "QSR Compass is decision support, not a guarantee. Results are calculated only from the assumptions entered and are not forecasts, audited profit, valuations, or legal, regulatory, tax or investment advice. Validate everything on the ground before signing a lease or investing.";

export interface Kpi {
  label: string;
  value: string;
  note: string;
}

export interface NextStep {
  priority: "critical" | "high" | "evidence" | "plan";
  text: string;
}

export interface Report {
  businessName: string;
  category: string;
  city: string;
  date: string;
  finance: FinanceResult;
  scenarios: Record<ScenarioKey, FinanceResult>;
  sensitivity: ReturnType<typeof sensitivity>;
  formats: FormatResult[];
  preferred: FormatResult | undefined;
  sites: SiteResult[];
  best: SiteResult | undefined;
  focusSiteId: string;
  focusFormat: FormatId;
  nogo: NoGoResult;
  dayparts: ReturnType<typeof analyzeDayparts>;
  demand: ReturnType<typeof summarizeDemand>;
  traction: TractionPlan;
  evidence: { answered: number; total: number; pct: number };
  primaryRisk: string;
  kpis: Kpi[];
  summary: string[];
  nextSteps: NextStep[];
}

export const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
export const lakh = (v: number) => (Math.abs(v) >= 100000 ? `₹${(v / 100000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} lakh` : inr(v));

export function buildReport(a: Analysis, now = new Date()): Report {
  const finance = calculateFinance(a.finance);
  const sc = scenarios(a.finance);
  const sens = sensitivity(a.finance);
  const formats = compareFormats(a);
  const preferred = preferredFormat(formats);
  const sites = rankSites(a);
  const best = bestSite(sites);
  const focusSite = a.sites.find((s) => s.id === a.focusSiteId) ?? a.sites.find((s) => s.id === best?.id) ?? a.sites[0];
  const focusFormat: FormatId = a.focusFormat || focusSite?.format || preferred?.id || "high_street";
  const nogo = runNoGo(a, focusSite, focusFormat, finance);
  const dayparts = analyzeDayparts(a);
  const demand = summarizeDemand(a, finance.contributionPerOrder);
  const tractionSite = a.sites.find((s) => s.id === a.traction.siteId);
  const traction = buildTraction(a, finance.contributionPerOrder, tractionSite?.format ?? focusFormat);

  const checks = nogo.gates.flatMap((g) => g.checks).filter((c) => !c.optional);
  const answered = checks.filter((c) => c.state !== "missing").length;
  const evidence = { answered, total: checks.length, pct: checks.length ? Math.round((answered / checks.length) * 100) : 0 };

  const firstOf = (pred: (c: GateCheck) => boolean) => nogo.gates.flatMap((g) => g.checks).find(pred);
  const risk = firstOf((c) => c.state === "fail" && Boolean(c.critical)) ?? firstOf((c) => c.state === "fail") ?? firstOf((c) => c.state === "warn" && !c.optional);
  const primaryRisk = risk ? `${risk.label}: ${risk.detail}` : finance.ok && sens.tornado[0] ? `Most sensitive to ${sens.tornado[0].label.toLowerCase()}.` : "Not enough information yet.";

  const be = finance.breakEven;
  const kpis: Kpi[] = [
    { label: "Best-supported location", value: best ? best.name : "None yet", note: best ? `Score ${best.score}/100${best.state === "provisional" ? " (provisional)" : ""}` : "Add evidence to score sites" },
    { label: "Preferred format", value: preferred ? preferred.name : "None feasible yet", note: preferred ? statusNote(preferred) : "Check FormatFit assumptions" },
    { label: "Monthly fixed costs", value: finance.fixedMonthly > 0 ? inr(finance.fixedMonthly) : "—", note: "Rent, team, utilities and overheads" },
    {
      label: "Break-even orders / day",
      value: !finance.ok ? "Incomplete" : be.kind === "orders" ? `${Math.ceil(be.perDay)}` : be.kind === "zero" ? "0" : "Not reachable",
      note: !finance.ok ? "Complete step 4" : be.kind === "none" ? "Orders don't cover variable costs" : `vs ${Math.round(a.finance.ordersPerDay)} expected`,
    },
    { label: "Estimated initial investment", value: finance.investment.totalCash > 0 ? lakh(finance.investment.totalCash) : "—", note: `incl. ${lakh(finance.investment.deposit)} recoverable deposit` },
    { label: "Primary investment risk", value: risk ? risk.label : "—", note: risk ? risk.detail : "No failed checks so far" },
    { label: "Evidence completeness", value: `${evidence.pct}%`, note: `${evidence.answered} of ${evidence.total} decision checks answered` },
  ];

  const summary: string[] = [];
  const name = a.profile.businessName || "This QSR";
  summary.push(
    `${name} is a ${a.profile.price === "mid" ? "mid-range" : a.profile.price} ${CATEGORIES[a.profile.category].toLowerCase()} concept${a.profile.city ? ` in ${a.profile.city}` : ""}. The decision checks ran on ${focusSite ? focusSite.name : "no site yet"} as a ${FORMATS[focusFormat].name.toLowerCase()}.`,
  );
  if (finance.ok) {
    summary.push(
      be.kind === "none"
        ? `Each order loses ${inr(-finance.contributionPerOrder)} after variable costs, so no sales volume can cover the ${inr(finance.fixedMonthly)} of monthly fixed costs.`
        : `Each order contributes about ${inr(finance.contributionPerOrder)} after variable costs. With ${inr(finance.fixedMonthly)} of fixed costs a month, break-even is ${be.kind === "orders" ? `${Math.ceil(be.perDay)} orders a day` : "immediate"}; at the expected ${Math.round(a.finance.ordersPerDay)} orders the month ${finance.operatingResult >= 0 ? `makes about ${inr(finance.operatingResult)}` : `loses about ${inr(-finance.operatingResult)}`} before tax, interest and depreciation.`,
    );
  } else summary.push(`The financial model is incomplete (missing ${finance.missing.slice(0, 3).join(", ")}${finance.missing.length > 3 ? "…" : ""}).`);
  if (preferred) summary.push(`FormatFit: ${preferred.name} is the best-supported format on these assumptions (${statusNote(preferred).toLowerCase()}).`);
  if (best) summary.push(`SiteDNA: ${best.name} scores ${best.score}/100 with ${best.completeness}% of the evidence in place.`);
  summary.push(`No-Go Engine: ${VERDICT_LABEL[nogo.verdict]}. ${nogo.headline}`);

  const nextSteps: NextStep[] = [];
  for (const c of nogo.unresolved) {
    if (c.state === "fail" && c.critical) nextSteps.push({ priority: "critical", text: `${c.label} — ${c.action ?? c.detail}` });
  }
  for (const c of nogo.unresolved) if (c.state === "fail" && !c.critical) nextSteps.push({ priority: "high", text: `${c.label} — ${c.action ?? c.detail}` });
  for (const c of nogo.unresolved) if (c.state === "missing" && !c.optional) nextSteps.push({ priority: "evidence", text: `${c.label} — ${c.action ?? c.detail}` });
  for (const e of a.experiments.filter((x) => x.status !== "done")) nextSteps.push({ priority: "plan", text: `Run the ${demand.results.find((r) => r.id === e.id)?.name.toLowerCase()}${e.hypothesis ? `: ${e.hypothesis}` : ""}` });
  if (!a.experiments.length) nextSteps.push({ priority: "plan", text: "Plan at least one test that takes real money (pop-up, pre-order or menu trial) before signing." });
  nextSteps.push({ priority: "plan", text: "Prepare the 30-day launch plan and the codes to measure each tactic." });

  return {
    businessName: a.profile.businessName,
    category: a.profile.category === "other" && a.profile.categoryOther ? a.profile.categoryOther : CATEGORIES[a.profile.category],
    city: a.profile.city,
    date: now.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }),
    finance,
    scenarios: sc,
    sensitivity: sens,
    formats,
    preferred,
    sites,
    best,
    focusSiteId: focusSite?.id ?? "",
    focusFormat,
    nogo,
    dayparts,
    demand,
    traction,
    evidence,
    primaryRisk,
    kpis,
    summary,
    nextSteps,
  };
}

function statusNote(f: FormatResult) {
  if (f.status === "suitable") return "Potentially suitable";
  if (f.status === "validate") return "Requires further validation";
  return "Not feasible under current constraints";
}

/**
 * The only analysis details a consultation request may carry — and only when
 * the visitor ticks the box. No addresses, site names, rents or full model.
 */
export function consultSummary(r: Report): string {
  const be = r.finance.breakEven;
  return [
    `Concept: ${r.category}${r.city ? `, ${r.city}` : ""}`,
    `Format being considered: ${FORMATS[r.focusFormat].name}`,
    `Break-even (from their assumptions): ${!r.finance.ok ? "model incomplete" : be.kind === "orders" ? `${Math.ceil(be.perDay)} orders/day` : be.kind === "zero" ? "0 orders/day" : "not reachable"}`,
    `No-Go status: ${VERDICT_LABEL[r.nogo.verdict]}`,
    `Evidence completeness: ${r.evidence.pct}%`,
  ].join("\n");
}
