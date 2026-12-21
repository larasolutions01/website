/**
 * DemandProof — pre-launch experiments and their results. Interest (views,
 * clicks, "I'd buy") is always kept apart from paid purchases.
 */
import { isNum } from "./finance";
import { EXPERIMENTS } from "./options";
import type { Analysis, Experiment, ExperimentType } from "./types";

/** Which result the experiment's target is measured against. */
export const TARGET_ON: Record<ExperimentType, "purchases" | "interest"> = {
  survey: "interest",
  footfall: "interest",
  competitor: "interest",
  popup: "purchases",
  landing: "purchases",
  ads: "purchases",
  menu_trial: "purchases",
};

export type Signal = "purchases" | "interest_only" | "none";

export interface ExperimentResult {
  id: string;
  type: ExperimentType;
  name: string;
  hasResults: boolean;
  signal: Signal;
  interest: number;
  enquiries: number;
  purchases: number;
  /** Purchases ÷ enquiries (%). */
  conversionPct: number | null;
  /** Spend ÷ purchases. */
  cac: number | null;
  avgTicket: number | null;
  /** Purchases × contribution per order − spend. */
  contributionAfterCost: number | null;
  targetMet: boolean | null;
}

const n0 = (v: number) => (isNum(v) && v > 0 ? v : 0);

export function evaluateExperiment(e: Experiment, contributionPerOrder: number): ExperimentResult {
  const interest = n0(e.interest);
  const enquiries = n0(e.enquiries);
  const purchases = n0(e.purchases);
  const spend = n0(e.spend);
  const hasResults = e.status !== "planned" && (interest > 0 || enquiries > 0 || purchases > 0 || spend > 0);
  const signal: Signal = purchases > 0 ? "purchases" : interest > 0 || enquiries > 0 ? "interest_only" : "none";
  const measured = TARGET_ON[e.type] === "purchases" ? purchases : interest;
  return {
    id: e.id,
    type: e.type,
    name: EXPERIMENTS[e.type].name,
    hasResults,
    signal,
    interest,
    enquiries,
    purchases,
    conversionPct: enquiries > 0 ? (purchases / enquiries) * 100 : null,
    cac: purchases > 0 ? spend / purchases : null,
    avgTicket: purchases > 0 && n0(e.revenue) > 0 ? e.revenue / purchases : null,
    contributionAfterCost: hasResults && purchases > 0 && Number.isFinite(contributionPerOrder) ? purchases * contributionPerOrder - spend : hasResults && spend > 0 ? -spend : null,
    targetMet: hasResults && isNum(e.target) && e.target > 0 ? measured >= e.target : null,
  };
}

/**
 * Responses needed to estimate a share (e.g. "would buy") within ±margin at
 * 95% confidence, assuming the most cautious 50% split.
 */
export function sampleSizeForShare(marginPct: number, p = 0.5) {
  if (!(marginPct > 0)) return null;
  const e = marginPct / 100;
  return Math.ceil((1.96 * 1.96 * p * (1 - p)) / (e * e));
}

export function summarizeDemand(a: Analysis, contributionPerOrder: number) {
  const results = a.experiments.map((e) => evaluateExperiment(e, contributionPerOrder));
  const done = results.filter((r) => r.hasResults);
  const totalSpend = a.experiments.reduce((s, e) => s + (e.status !== "planned" ? n0(e.spend) : 0), 0);
  const plannedBudget = a.experiments.reduce((s, e) => s + n0(e.budget), 0);
  const purchases = done.reduce((s, r) => s + r.purchases, 0);
  const interest = done.reduce((s, r) => s + r.interest + r.enquiries, 0);
  return {
    results,
    planned: results.length,
    withResults: done.length,
    plannedBudget,
    totalSpend,
    purchases,
    interest,
    blendedCac: purchases > 0 ? totalSpend / purchases : null,
    research: done.some((r) => r.type === "survey" || r.type === "competitor" || r.type === "footfall"),
    purchaseTests: done.some((r) => TARGET_ON[r.type] === "purchases"),
    missedTargets: done.filter((r) => r.targetMet === false).map((r) => r.name),
  };
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;
