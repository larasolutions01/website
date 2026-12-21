/**
 * SiteDNA — evidence-based weighted scoring of candidate locations.
 * Each criterion is scored 0–100 from what the visitor entered. Missing inputs
 * are never scored as zero or as perfect: the criterion is left out, the score
 * becomes provisional (or incomplete), and the gap is listed.
 */
import { breakEvenOf, isNum, mixContribution, type BreakEven } from "./finance";
import { effectiveMix } from "./formats";
import { AUDIENCES, CRITERIA, CRITERION_ORDER, FORMATS, INFRA, INFRA_ORDER } from "./options";
import type { Analysis, CriterionId, Rating, Site } from "./types";

export const DEFAULT_WEIGHTS: Record<CriterionId, number> = { customer: 25, financial: 25, access: 15, competition: 15, delivery: 10, infrastructure: 10 };

/** Rent + maintenance as % of sales: at or below this scores 100… */
export const RENT_RATIO_GOOD = 8;
/** …at or above this scores 0. A rule of thumb, shown to the visitor. */
export const RENT_RATIO_BAD = 25;

export type EvidenceState = "verified" | "estimated" | "missing";

export interface CriterionScore {
  id: CriterionId;
  applicable: boolean;
  score: number | null;
  evidence: EvidenceState;
  /** Weight after redistributing non-applicable criteria (sums to 100). */
  weight: number;
  detail: string;
}

export type SiteBand = "strong" | "promising" | "mixed" | "weak";
export const BAND_LABEL: Record<SiteBand, string> = { strong: "Strong", promising: "Promising", mixed: "Mixed", weak: "Weak" };
export const bandOf = (s: number): SiteBand => (s >= 75 ? "strong" : s >= 60 ? "promising" : s >= 45 ? "mixed" : "weak");

export interface SiteResult {
  id: string;
  name: string;
  criteria: CriterionScore[];
  /** Weighted score over the criteria with evidence (null when under half the weight has evidence). */
  score: number | null;
  /** % of the applicable weight that has evidence. */
  completeness: number;
  /** % of the applicable weight backed by verified evidence. */
  verifiedPct: number;
  state: "complete" | "provisional" | "incomplete";
  band: SiteBand | null;
  blocked: boolean;
  rentRatioPct: number | null;
  breakEven: BreakEven;
  fixedMonthly: number;
  contributionPerOrder: number;
  advantages: string[];
  disadvantages: string[];
  missing: string[];
  financialRisks: string[];
  restrictions: string[];
  recommendation: string;
}

const ratingScore = (r: Rating) => (isNum(r) ? ((Math.min(5, Math.max(1, r)) - 1) / 4) * 100 : null);
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function competitionScore(count: number) {
  if (count <= 0) return 60; // nobody nearby: unproven demand
  if (count <= 3) return 100;
  if (count <= 6) return 70;
  if (count <= 10) return 45;
  return 25;
}

export function scoreSite(a: Analysis, site: Site): SiteResult {
  const p = a.profile;
  const fin = a.finance;
  const fmt = a.formats[site.format];
  const deliveryPlanned = p.channels.includes("aggregator") || p.channels.includes("direct_delivery");
  const raw: Record<CriterionId, { score: number | null; applicable: boolean; detail: string }> = {} as never;

  // Customer fit and demand evidence.
  {
    const audiences = p.audiences.filter((x) => x !== "mixed");
    // Each target group present at the site counts fully; a "mixed" site counts half for groups not named.
    let segScore: number | null = null;
    if (site.segments.length) {
      segScore = audiences.length
        ? (audiences.reduce((s, x) => s + (site.segments.includes(x) ? 1 : site.segments.includes("mixed") ? 0.5 : 0), 0) / audiences.length) * 100
        : 70;
    }
    const foot = ratingScore(site.footfallRating);
    const s = segScore !== null && foot !== null ? 0.5 * segScore + 0.5 * foot : (segScore ?? foot);
    const parts = [];
    if (segScore !== null) parts.push(`${Math.round(segScore)}% of your target customer groups are present`);
    if (foot !== null) parts.push(`observed target footfall rated ${site.footfallRating}/5`);
    raw.customer = { score: s, applicable: true, detail: parts.length ? `${parts.join("; ")}.` : "No customer segments or footfall observation entered." };
  }

  // Rent and financial feasibility.
  const m = mixContribution(fin, effectiveMix(a, site.format));
  const days = isNum(fin.daysPerMonth) ? fin.daysPerMonth : 0;
  const or0 = (v: number) => (isNum(v) ? v : 0);
  const occupancy = or0(site.rent) + or0(site.maintenance);
  const fixedMonthly = occupancy + or0(fmt.salaries) + or0(fmt.utilities) + or0(fmt.otherFixed);
  const breakEven = breakEvenOf(fixedMonthly, m.contribution, days);
  let rentRatioPct: number | null = null;
  {
    const sales = m.net * or0(site.expectedOrdersPerDay) * days;
    if (isNum(site.rent) && isNum(site.expectedOrdersPerDay) && sales > 0) {
      rentRatioPct = (occupancy / sales) * 100;
      let s = clamp(((RENT_RATIO_BAD - rentRatioPct) / (RENT_RATIO_BAD - RENT_RATIO_GOOD)) * 100);
      let detail = `Rent and maintenance would be ${rentRatioPct.toFixed(1)}% of estimated sales.`;
      if (breakEven.kind === "none") {
        s = 0;
        detail += " Each order makes no contribution, so no volume covers costs.";
      } else if (breakEven.kind === "orders" && site.expectedOrdersPerDay < breakEven.perDay) {
        s = Math.min(s, 30);
        detail += ` Your estimate (${Math.round(site.expectedOrdersPerDay)}/day) is below this site's break-even (${Math.ceil(breakEven.perDay)}/day).`;
      }
      raw.financial = { score: s, applicable: true, detail };
    } else raw.financial = { score: null, applicable: true, detail: "Needs the monthly rent and your estimate of orders per day here." };
  }

  // Accessibility and visibility.
  {
    const s = avg([ratingScore(site.visibility), ratingScore(site.accessibility), ratingScore(site.parking)]);
    const n = [site.visibility, site.accessibility, site.parking].filter(isNum).length;
    raw.access = {
      score: s,
      applicable: true,
      detail: s === null ? "No visibility, access or parking ratings yet." : `Average of ${n} rating${n === 1 ? "" : "s"} (visibility ${fmtR(site.visibility)}, access ${fmtR(site.accessibility)}, parking/pickup ${fmtR(site.parking)}).`,
    };
  }

  // Competition and differentiation.
  {
    const diff = ratingScore(site.differentiation);
    const hasCount = isNum(site.competitors);
    const comp = hasCount ? competitionScore(site.competitors) : null;
    const s = diff !== null && comp !== null ? 0.6 * diff + 0.4 * comp : null;
    raw.competition = {
      score: s,
      applicable: true,
      detail:
        s === null
          ? "Needs the number of nearby competitors you counted and how different your offer is."
          : `${site.competitors} direct competitor${site.competitors === 1 ? "" : "s"} counted nearby; differentiation rated ${site.differentiation}/5.`,
    };
  }

  // Delivery suitability.
  {
    const s = ratingScore(site.riderAccess);
    raw.delivery = deliveryPlanned
      ? { score: s, applicable: true, detail: s === null ? "No rider-access rating yet." : `Rider access, parking and pickup rated ${site.riderAccess}/5.` }
      : { score: null, applicable: false, detail: "Not scored — you don't plan delivery." };
  }

  // Infrastructure and regulatory feasibility.
  const blockers: string[] = [];
  {
    const yes = INFRA_ORDER.filter((k) => site.infra[k] === "yes").length;
    const no = INFRA_ORDER.filter((k) => site.infra[k] === "no");
    const known = yes + no.length;
    for (const k of no) if (INFRA[k].critical) blockers.push(INFRA[k].label);
    raw.infrastructure = {
      // Only confirmed checks earn points; unanswered ones are also listed as missing evidence.
      score: known === 0 ? null : blockers.length ? 0 : (yes / INFRA_ORDER.length) * 100,
      applicable: true,
      detail: known === 0 ? "None of the infrastructure or licence checks are answered yet." : `${yes} of ${INFRA_ORDER.length} checks confirmed, ${no.length} not possible, ${INFRA_ORDER.length - known} still unknown.`,
    };
  }

  // Weights: drop non-applicable criteria and rescale to 100.
  const applicableWeight = CRITERION_ORDER.filter((id) => raw[id].applicable).reduce((s, id) => s + Math.max(0, or0(a.weights[id])), 0);
  const criteria: CriterionScore[] = CRITERION_ORDER.map((id) => {
    const r = raw[id];
    const w = r.applicable && applicableWeight > 0 ? (Math.max(0, or0(a.weights[id])) / applicableWeight) * 100 : 0;
    return { id, applicable: r.applicable, score: r.score === null ? null : Math.round(r.score), evidence: r.score === null ? "missing" : site.evidence[id], weight: w, detail: r.detail };
  });
  const scored = criteria.filter((c) => c.applicable && c.score !== null);
  const scoredWeight = scored.reduce((s, c) => s + c.weight, 0);
  const completeness = Math.round(scoredWeight);
  const verifiedPct = Math.round(scored.filter((c) => c.evidence === "verified").reduce((s, c) => s + c.weight, 0));
  const state: SiteResult["state"] = scoredWeight >= 99.5 ? "complete" : scoredWeight >= 50 ? "provisional" : "incomplete";
  const score = state === "incomplete" || scoredWeight === 0 ? null : Math.round(scored.reduce((s, c) => s + (c.score as number) * c.weight, 0) / scoredWeight);

  const advantages: string[] = [];
  const disadvantages: string[] = [];
  for (const c of criteria) {
    if (!c.applicable || c.score === null) continue;
    if (c.score >= 70) advantages.push(`${CRITERIA[c.id].short}: ${c.detail}`);
    else if (c.score < 45) disadvantages.push(`${CRITERIA[c.id].short}: ${c.detail}`);
  }
  const missing = criteria.filter((c) => c.applicable && c.score === null).map((c) => `${CRITERIA[c.id].name}: ${c.detail}`);
  for (const k of INFRA_ORDER) if (site.infra[k] === "unknown") missing.push(`Check: ${INFRA[k].label.toLowerCase()}.`);

  const financialRisks: string[] = [];
  if (rentRatioPct !== null && rentRatioPct > 15) financialRisks.push(`Rent and maintenance are ${rentRatioPct.toFixed(1)}% of estimated sales.`);
  if (breakEven.kind === "orders" && isNum(site.expectedOrdersPerDay) && site.expectedOrdersPerDay < breakEven.perDay)
    financialRisks.push(`Estimated ${Math.round(site.expectedOrdersPerDay)} orders/day vs break-even ${Math.ceil(breakEven.perDay)}/day.`);
  if (breakEven.kind === "none") financialRisks.push("Orders make no contribution under current cost assumptions.");
  const setup = or0(site.deposit) + or0(site.fitOut);
  if (isNum(p.budget) && p.budget > 0 && setup > p.budget) financialRisks.push(`Deposit and fit-out (${inrShort(setup)}) exceed your budget.`);
  if (isNum(fmt.areaSqft) && isNum(site.areaSqft) && site.areaSqft < fmt.areaSqft * 0.8)
    financialRisks.push(`${Math.round(site.areaSqft)} sq ft is well below the ~${Math.round(fmt.areaSqft)} sq ft you assumed for a ${FORMATS[site.format].short.toLowerCase()}.`);

  const restrictions = [...blockers.map((b) => `Not possible: ${b.toLowerCase()}.`)];
  if (site.limitations.trim()) restrictions.push(`Noted: ${site.limitations.trim()}`);

  let recommendation: string;
  if (blockers.length) recommendation = "Blocked — a critical premises check failed. Resolve it or drop this site before spending more time on it.";
  else if (state === "incomplete") recommendation = "Not enough evidence to score yet. Fill the missing items before comparing this site.";
  else {
    const b = bandOf(score as number);
    recommendation =
      b === "strong"
        ? "Strong on the evidence entered — move it to on-site validation and lease due diligence."
        : b === "promising"
          ? "Promising — worth validating, with attention to its weaker criteria."
          : b === "mixed"
            ? "Mixed — only pursue if its weaknesses can be fixed or negotiated (e.g. rent)."
            : "Weak on the evidence entered — likely better options exist.";
    if (state === "provisional") recommendation += " Provisional until the missing evidence is added.";
  }

  return {
    id: site.id,
    name: site.name || "Untitled site",
    criteria,
    score,
    completeness,
    verifiedPct,
    state,
    band: score === null ? null : bandOf(score),
    blocked: blockers.length > 0,
    rentRatioPct,
    breakEven,
    fixedMonthly,
    contributionPerOrder: m.contribution,
    advantages,
    disadvantages,
    missing,
    financialRisks,
    restrictions,
    recommendation,
  };
}

const fmtR = (r: Rating) => (isNum(r) ? `${r}/5` : "—");
const inrShort = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

/** All sites, best-supported first: unblocked, then score, then completeness. */
export function rankSites(a: Analysis): SiteResult[] {
  return a.sites
    .map((s) => scoreSite(a, s))
    .sort((x, y) => Number(x.blocked) - Number(y.blocked) || (y.score ?? -1) - (x.score ?? -1) || y.completeness - x.completeness);
}

export function bestSite(results: SiteResult[]): SiteResult | undefined {
  const r = results[0];
  return r && !r.blocked && r.score !== null ? r : undefined;
}

export const segmentLabel = (s: Site) => s.segments.map((x) => AUDIENCES[x]).join(", ");
