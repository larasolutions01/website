/**
 * The No-Go Engine — four independent decision gates. It is willing to say
 * "stop": a critical failure blocks, any failed check is high risk, and missing
 * evidence asks for more before a lease. A pass is never an approval to sign.
 */
import { isNum, scenarios, type FinanceResult } from "./finance";
import { summarizeDemand } from "./demand";
import { DAYPART_ORDER, FORMATS, INFRA, INFRA_ORDER } from "./options";
import type { Analysis, Check, FormatId, Site } from "./types";

export type CheckState = "pass" | "warn" | "fail" | "missing";
export type GateId = "operational" | "financial" | "demand" | "execution";
export type Verdict = "proceed" | "evidence" | "high_risk" | "blocked";

export const VERDICT_LABEL: Record<Verdict, string> = {
  proceed: "Proceed to next validation step",
  evidence: "More evidence required",
  high_risk: "High-risk — reassess",
  blocked: "Blocked — critical issue identified",
};

export const GATE_NAME: Record<GateId, string> = {
  operational: "Gate 1 — Operational feasibility",
  financial: "Gate 2 — Financial feasibility",
  demand: "Gate 3 — Demand evidence",
  execution: "Gate 4 — Execution readiness",
};

export interface GateCheck {
  label: string;
  state: CheckState;
  detail: string;
  /** A failure here blocks the decision. */
  critical?: boolean;
  /** Nice to have — missing it doesn't hold the decision back. */
  optional?: boolean;
  /** What to do about it (shown in the checklist). */
  action?: string;
}

export interface Gate {
  id: GateId;
  name: string;
  checks: GateCheck[];
  status: "pass" | "warn" | "fail" | "blocked" | "missing";
}

export interface NoGoResult {
  site: Site | undefined;
  format: FormatId;
  gates: Gate[];
  verdict: Verdict;
  headline: string;
  reasons: string[];
  unresolved: GateCheck[];
}

const fromCheck = (c: Check, label: string, action: string, critical = false): GateCheck =>
  c === "yes" ? { label, state: "pass", detail: "Confirmed." } : c === "no" ? { label, state: "fail", detail: "Answered “no”.", critical, action } : { label, state: "missing", detail: "Not checked yet.", action };

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function gateStatus(checks: GateCheck[]): Gate["status"] {
  if (checks.some((c) => c.state === "fail" && c.critical)) return "blocked";
  if (checks.some((c) => c.state === "fail")) return "fail";
  if (checks.some((c) => c.state === "missing" && !c.optional)) return "missing";
  if (checks.some((c) => c.state === "warn")) return "warn";
  return "pass";
}

export function runNoGo(a: Analysis, site: Site | undefined, format: FormatId, fin: FinanceResult): NoGoResult {
  const fmt = a.formats[format];
  const gates: Gate[] = [];

  // Gate 1 — operational.
  {
    const checks: GateCheck[] = [];
    if (!site) checks.push({ label: "A candidate site to check", state: "missing", detail: "Add at least one location in step 3.", action: "Add a candidate location." });
    else {
      if (isNum(site.areaSqft) && isNum(fmt.areaSqft) && fmt.areaSqft > 0) {
        const r = site.areaSqft / fmt.areaSqft;
        checks.push(
          r < 0.6
            ? { label: "Space for the kitchen", state: "fail", critical: true, detail: `${Math.round(site.areaSqft)} sq ft is under 60% of the ~${Math.round(fmt.areaSqft)} sq ft you assumed for a ${FORMATS[format].short.toLowerCase()}.`, action: "Get a kitchen layout drawn for this premises, or choose a larger site or smaller format." }
            : r < 0.8
              ? { label: "Space for the kitchen", state: "warn", detail: `${Math.round(site.areaSqft)} sq ft is tight against the ~${Math.round(fmt.areaSqft)} sq ft you assumed.`, action: "Confirm the equipment fits with a layout drawing." }
              : { label: "Space for the kitchen", state: "pass", detail: `${Math.round(site.areaSqft)} sq ft against ~${Math.round(fmt.areaSqft)} sq ft assumed.` },
        );
      } else checks.push({ label: "Space for the kitchen", state: "missing", detail: "Needs the site's area and the format's assumed area.", action: "Enter the carpet area and get a kitchen layout." });
      for (const k of INFRA_ORDER) {
        const c = fromCheck(site.infra[k], INFRA[k].label, INFRA[k].critical ? "Resolve before negotiating the lease — this can make the site unusable." : "Check with the landlord or a consultant.", INFRA[k].critical);
        checks.push(c);
      }
      if (site.limitations.trim()) checks.push({ label: "Property restrictions noted", state: "warn", detail: site.limitations.trim(), action: "Get the restriction in writing and check its effect on operations." });
    }
    checks.push({ label: "Regulatory clearance", state: "warn", optional: true, detail: "This tool can't confirm legal or licensing clearance — it only records what you've checked.", action: "Confirm licences and permissions with the authorities or a qualified consultant." });
    gates.push({ id: "operational", name: GATE_NAME.operational, checks, status: gateStatus(checks) });
  }

  // Gate 2 — financial.
  {
    const checks: GateCheck[] = [];
    if (!fin.ok) checks.push({ label: "Financial model complete", state: "missing", detail: `Missing: ${fin.missing.join(", ")}.`, action: "Complete the financial assumptions in step 4." });
    if (fin.breakEven.kind === "none")
      checks.push({ label: "Each order makes money", state: "fail", critical: true, detail: `Contribution per order is ${inr(fin.contributionPerOrder)}, so no sales volume covers fixed costs.`, action: "Raise prices, cut ingredient or packaging cost, or reduce aggregator dependence." });
    else checks.push({ label: "Each order makes money", state: "pass", detail: `Contribution of ${inr(fin.contributionPerOrder)} per order (${fin.marginPct.toFixed(0)}% of net order value).` });
    if (fin.breakEven.kind === "orders") {
      const be = fin.breakEven.perDay;
      const exp = a.finance.ordersPerDay;
      checks.push(
        !isNum(exp)
          ? { label: "Expected orders cover break-even", state: "missing", detail: "No expected orders entered.", action: "Estimate orders per day from your counts or comparables." }
          : exp < be
            ? { label: "Expected orders cover break-even", state: "fail", detail: `Expected ${Math.round(exp)} orders/day vs break-even ${Math.ceil(be)}/day — a monthly loss of ${inr(-fin.operatingResult)}.`, action: "Lower fixed costs (rent, team) or find evidence for higher volume." }
            : exp < be * 1.2
              ? { label: "Expected orders cover break-even", state: "warn", detail: `Expected ${Math.round(exp)} orders/day is within 20% of break-even (${Math.ceil(be)}).`, action: "Negotiate rent or build a cost buffer." }
              : { label: "Expected orders cover break-even", state: "pass", detail: `Expected ${Math.round(exp)} orders/day vs break-even ${Math.ceil(be)}/day.` },
      );
    }
    const sc = scenarios(a.finance);
    if (fin.ok)
      checks.push(
        sc.conservative.operatingResult < 0
          ? { label: "Conservative scenario", state: "warn", detail: `Your conservative case loses ${inr(-sc.conservative.operatingResult)} a month.`, action: "Plan how you'd fund or cut costs if the conservative case happens." }
          : { label: "Conservative scenario", state: "pass", detail: `Conservative case still makes ${inr(sc.conservative.operatingResult)} a month.` },
      );
    const budget = a.profile.budget;
    const need = fin.investment.totalCash;
    checks.push(
      !isNum(budget) || budget <= 0
        ? { label: "Startup funding is enough", state: "missing", detail: "No budget entered.", action: "Enter your available budget in step 1." }
        : need > budget
          ? { label: "Startup funding is enough", state: "fail", detail: `Opening needs ${inr(need)} (setup, deposit and working capital) but the budget is ${inr(budget)} — a gap of ${inr(need - budget)}.`, action: "Close the funding gap or reduce setup cost before committing." }
          : { label: "Startup funding is enough", state: "pass", detail: `Opening needs ${inr(need)} of your ${inr(budget)} budget.` },
    );
    if (fin.ok) {
      const wc = fin.investment.workingCapital;
      checks.push(
        wc < fin.rampFunding
          ? { label: "Working capital covers the ramp-up", state: "fail", detail: `Early-month losses while orders build up come to about ${inr(fin.rampFunding)}, but the working capital reserve is ${inr(wc)}.`, action: "Increase the working-capital reserve or shorten the ramp-up." }
          : wc < fin.fixedMonthly
            ? { label: "Working capital covers the ramp-up", state: "warn", detail: `The reserve (${inr(wc)}) is less than one month of fixed costs (${inr(fin.fixedMonthly)}).`, action: "Hold at least one to three months of fixed costs in reserve." }
            : { label: "Working capital covers the ramp-up", state: "pass", detail: `Reserve of ${inr(wc)} covers ramp-up losses of about ${inr(fin.rampFunding)}.` },
      );
      const pb = fin.paybackWithRampMonths;
      checks.push(
        pb === null
          ? { label: "Payback under these assumptions", state: "fail", detail: "The setup spend is not repaid within 5 years under these assumptions.", action: "Rework the model — lower setup or fixed costs, or validate higher volume." }
          : pb > 36
            ? { label: "Payback under these assumptions", state: "warn", detail: `About ${pb} months to repay the setup spend, including ramp-up.`, action: "Check that lease length and lock-in are longer than the payback period." }
            : { label: "Payback under these assumptions", state: "pass", detail: `About ${pb} months to repay the setup spend, including ramp-up.` },
      );
    }
    checks.push(fromCheck(a.execution.fundingConfirmed, "Funding is confirmed (savings, loan or investors)", "Confirm the funding source before signing anything."));
    gates.push({ id: "financial", name: GATE_NAME.financial, checks, status: gateStatus(checks) });
  }

  // Gate 3 — demand evidence.
  {
    const checks: GateCheck[] = [];
    const d = summarizeDemand(a, fin.contributionPerOrder);
    const counts = site ? DAYPART_ORDER.filter((x) => isNum(site.daypartCounts[x])).length : 0;
    if (!site || counts === 0) checks.push({ label: "Customer observations at the site", state: "missing", detail: "No footfall counts entered for this site.", action: "Count target customers at the site in each daypart (step 3)." });
    else if (site.daypartSource === "example") checks.push({ label: "Customer observations at the site", state: "missing", detail: "The counts are fictional example data.", action: "Replace the example counts with your own observations." });
    else checks.push({ label: "Customer observations at the site", state: counts >= 4 ? "pass" : "warn", detail: `${counts} of 5 dayparts observed.`, action: counts >= 4 ? undefined : "Observe the remaining dayparts." });
    checks.push(
      site?.daypartSource === "comparable"
        ? { label: "Comparable outlet sales", state: "pass", detail: "Daypart data comes from comparable outlet sales." }
        : { label: "Comparable outlet sales", state: "missing", optional: true, detail: "Not provided (optional, if you can get it).", action: "Ask a comparable outlet owner or broker for sales patterns." },
    );
    checks.push(
      d.research
        ? { label: "Market research", state: "pass", detail: "A survey, footfall count or competitor check has results." }
        : { label: "Market research", state: "missing", detail: "No survey, footfall or competitor-check results recorded.", action: "Run a local survey or competitor check (step 6)." },
    );
    checks.push(
      d.purchases > 0
        ? { label: "Real purchase evidence", state: "pass", detail: `${d.purchases} paid purchase${d.purchases === 1 ? "" : "s"} recorded in tests.` }
        : d.interest > 0
          ? { label: "Real purchase evidence", state: "warn", detail: "Only interest signals so far (views, clicks or survey answers) — not the same as people paying.", action: "Run a pop-up, pre-order or menu trial that takes real money." }
          : { label: "Real purchase evidence", state: "missing", detail: "No test purchases recorded.", action: "Run a pop-up, pre-order or menu trial that takes real money." },
    );
    if (d.missedTargets.length) checks.push({ label: "Tests that missed their target", state: "warn", detail: d.missedTargets.join(", "), action: "Understand why before scaling up the investment." });
    gates.push({ id: "demand", name: GATE_NAME.demand, checks, status: gateStatus(checks) });
  }

  // Gate 4 — execution readiness.
  {
    const e = a.execution;
    const checks: GateCheck[] = [];
    const orders = a.finance.ordersPerDay;
    if (isNum(e.peakCapacityPerHour) && isNum(e.peakSharePct) && isNum(orders)) {
      const peak = (orders * e.peakSharePct) / 100;
      checks.push(
        peak > e.peakCapacityPerHour
          ? { label: "Kitchen keeps up at the busiest hour", state: "fail", detail: `About ${Math.ceil(peak)} orders in the busiest hour vs capacity of ${Math.round(e.peakCapacityPerHour)}.`, action: "Add equipment or staff for the peak, or simplify the menu." }
          : peak > e.peakCapacityPerHour * 0.85
            ? { label: "Kitchen keeps up at the busiest hour", state: "warn", detail: `About ${Math.ceil(peak)} orders in the busiest hour — ${Math.round((peak / e.peakCapacityPerHour) * 100)}% of capacity.`, action: "Plan prep and staffing for the peak." }
            : { label: "Kitchen keeps up at the busiest hour", state: "pass", detail: `About ${Math.ceil(peak)} orders in the busiest hour vs capacity of ${Math.round(e.peakCapacityPerHour)}.` },
      );
    } else checks.push({ label: "Kitchen keeps up at the busiest hour", state: "missing", detail: "Needs peak-hour capacity and the share of orders in the busiest hour.", action: "Time a kitchen trial to measure orders per hour." });
    if (isNum(e.serviceMinutes))
      checks.push(
        e.serviceMinutes > 15
          ? { label: "Service time", state: "warn", detail: `${e.serviceMinutes} minutes per order is long for quick service.`, action: "Simplify prep or pre-batch components." }
          : { label: "Service time", state: "pass", detail: `${e.serviceMinutes} minutes per order.` },
      );
    else checks.push({ label: "Service time", state: "missing", detail: "Not measured.", action: "Time typical orders in a kitchen trial." });
    checks.push(fromCheck(e.kitchenTrial, "Kitchen trial run with the real menu", "Run a trial to test recipes, timing and cost."));
    checks.push(fromCheck(e.staffingPlan, "Staffing plan and hiring", "Draw up shifts for each daypart and start hiring."));
    checks.push(fromCheck(e.suppliers, "Supplier arrangements (with a backup for key items)", "Agree prices and terms with at least two suppliers for key items."));
    if (a.profile.channels.includes("aggregator") || a.profile.channels.includes("direct_delivery"))
      checks.push(fromCheck(e.deliveryOps, "Delivery set-up (aggregator onboarding or riders)", "Start aggregator onboarding or arrange riders."));
    checks.push(fromCheck(e.hoursDefined, "Operating hours decided", "Set opening hours from your daypart observations."));
    gates.push({ id: "execution", name: GATE_NAME.execution, checks, status: gateStatus(checks) });
  }

  const all = gates.flatMap((g) => g.checks);
  const critical = all.filter((c) => c.state === "fail" && c.critical);
  const fails = all.filter((c) => c.state === "fail");
  const missing = all.filter((c) => c.state === "missing" && !c.optional);
  const verdict: Verdict = critical.length ? "blocked" : fails.length ? "high_risk" : missing.length ? "evidence" : "proceed";
  const reasons = (verdict === "blocked" ? critical : verdict === "high_risk" ? fails : verdict === "evidence" ? missing : all.filter((c) => c.state === "warn" && !c.optional)).map((c) => `${c.label}: ${c.detail}`);
  const where = site ? `${site.name || "this site"} as a ${FORMATS[format].name.toLowerCase()}` : `a ${FORMATS[format].name.toLowerCase()}`;
  const headline =
    verdict === "blocked"
      ? `Don't commit to ${where}: ${critical.length} critical issue${critical.length === 1 ? "" : "s"} must be resolved first.`
      : verdict === "high_risk"
        ? `${cap(where)} is high-risk on what you've entered: ${fails.length} check${fails.length === 1 ? "" : "s"} failed.`
        : verdict === "evidence"
          ? `Nothing has failed for ${where}, but ${missing.length} item${missing.length === 1 ? " is" : "s are"} unproven. Gather the evidence before a lease.`
          : `${cap(where)} passed every check you've answered. Move to the next validation step — this is not an approval to sign a lease.`;
  const unresolved = all.filter((c) => c.state !== "pass" && !(c.optional && c.state === "warn"));
  return { site, format, gates, verdict, headline, reasons, unresolved };
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Plain-text checklist of everything unresolved, for download. */
export function checklistText(r: NoGoResult, businessName: string, date: string) {
  const lines = [
    `LARA QSR Compass — Unresolved issues checklist`,
    `${businessName || "Your QSR"} · ${date}`,
    `Decision status: ${VERDICT_LABEL[r.verdict]}`,
    r.headline,
    "",
  ];
  for (const g of r.gates) {
    const open = g.checks.filter((c) => r.unresolved.includes(c));
    if (!open.length) continue;
    lines.push(g.name);
    for (const c of open) {
      const tag = c.state === "fail" ? (c.critical ? "CRITICAL" : "FAILED") : c.state === "missing" ? "MISSING" : "CHECK";
      lines.push(`[ ] ${tag}: ${c.label} — ${c.detail}${c.action ? ` → ${c.action}` : ""}`);
    }
    lines.push("");
  }
  lines.push("Decision support only — not legal, regulatory, financial or investment advice, and not an approval to sign a lease.");
  lines.push("Made with LARA QSR Compass · www.larasolutions.co.in");
  return lines.join("\n");
}
