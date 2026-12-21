import { describe, expect, it } from "vitest";
import { applyScenario, breakEvenOf, calculateFinance, cashCurve, channelResult, scenarios, sensitivity } from "@/lib/qsr-compass/finance";
import { compareFormats, evaluateFormat } from "@/lib/qsr-compass/formats";
import { competitionScore, rankSites, scoreSite } from "@/lib/qsr-compass/sites";
import { analyzeDayparts } from "@/lib/qsr-compass/dayparts";
import { evaluateExperiment, sampleSizeForShare } from "@/lib/qsr-compass/demand";
import { checklistText, runNoGo } from "@/lib/qsr-compass/nogo";
import { buildTraction } from "@/lib/qsr-compass/traction";
import { buildReport } from "@/lib/qsr-compass/report";
import { emptyAnalysis, emptyExperiment } from "@/lib/qsr-compass/defaults";
import { sampleAnalysis } from "@/lib/qsr-compass/sample";
import { normalizeAnalysis, parseAnalysisJson, serialize } from "@/lib/qsr-compass/storage";
import type { Finance } from "@/lib/qsr-compass/types";

/** A simple, hand-checkable model: one takeaway channel, no GST, no fees. */
function simple(over: Partial<Finance> = {}): Finance {
  const f = emptyAnalysis().finance;
  return {
    ...f,
    daysPerMonth: 30,
    ordersPerDay: 100,
    pricesIncludeGst: false,
    gstPct: 0,
    foodCostPct: 30,
    aggregatorPct: 0,
    paymentFeePct: 0,
    deliveryCostPerOrder: 0,
    laborPerOrder: 0,
    otherPerOrder: 0,
    channels: {
      dine_in: { sharePct: 0, aov: NaN, packaging: NaN, discountPct: NaN },
      takeaway: { sharePct: 100, aov: 200, packaging: 10, discountPct: 0 },
      direct_delivery: { sharePct: 0, aov: NaN, packaging: NaN, discountPct: NaN },
      aggregator: { sharePct: 0, aov: NaN, packaging: NaN, discountPct: NaN },
    },
    fixed: { rent: 50000, maintenance: 0, salaries: 80000, utilities: 20000, software: 0, licences: 0, marketing: 0, other: 0 },
    investment: { deposit: 300000, equipment: 500000, interiors: 400000, inventory: 50000, launchMarketing: 50000, workingCapital: 200000, other: 0 },
    rampMonths: 0,
    targetResult: 50000,
    ...over,
  };
}

describe("ProfitGate finance engine", () => {
  it("1. positive contribution: exact contribution, result and break-even", () => {
    const r = calculateFinance(simple());
    // 200 − 30% food (60) − packaging 10 = 130 per order.
    expect(r.ok).toBe(true);
    expect(r.contributionPerOrder).toBeCloseTo(130, 6);
    expect(r.fixedMonthly).toBe(150000);
    expect(r.monthlyContribution).toBeCloseTo(130 * 3000, 6);
    expect(r.operatingResult).toBeCloseTo(390000 - 150000, 6);
    expect(r.breakEven).toEqual({ kind: "orders", perDay: 150000 / (130 * 30) });
    expect(r.targetOrdersPerDay).toBeCloseTo(200000 / (130 * 30), 6);
    // Setup spend excludes the recoverable deposit and the working-capital reserve.
    expect(r.investment.setupSpend).toBe(1000000);
    expect(r.investment.totalCash).toBe(1500000);
    expect(r.paybackMonths).toBeCloseTo(1000000 / 240000, 6);
  });

  it("2. zero contribution: no finite break-even", () => {
    const r = calculateFinance(simple({ foodCostPct: 95 })); // 200 − 190 − 10 = 0
    expect(r.contributionPerOrder).toBeCloseTo(0, 6);
    expect(r.breakEven.kind).toBe("none");
    expect(r.targetOrdersPerDay).toBeNull();
    expect(r.paybackMonths).toBeNull();
  });

  it("3. negative contribution: no finite break-even, losses grow with volume", () => {
    const r = calculateFinance(simple({ foodCostPct: 100 }));
    expect(r.contributionPerOrder).toBeLessThan(0);
    expect(r.breakEven.kind).toBe("none");
    const more = calculateFinance(simple({ foodCostPct: 100, ordersPerDay: 200 }));
    expect(more.operatingResult).toBeLessThan(r.operatingResult);
  });

  it("4. zero fixed costs: break-even is zero orders", () => {
    const r = calculateFinance(simple({ fixed: { rent: 0, maintenance: 0, salaries: 0, utilities: 0, software: 0, licences: 0, marketing: 0, other: 0 } }));
    expect(r.breakEven).toEqual({ kind: "zero", reason: "no_fixed_costs" });
    expect(breakEvenOf(0, -5, 30).kind).toBe("zero");
  });

  it("5. missing financial data is reported, never treated as zero", () => {
    const r = calculateFinance(emptyAnalysis().finance);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(expect.arrayContaining(["Expected orders per day", "Ingredient cost %", "Rent", "Salaries", "Utilities"]));
    const noAov = calculateFinance(simple({ channels: { ...simple().channels, takeaway: { sharePct: 100, aov: NaN, packaging: 10, discountPct: 0 } } }));
    expect(noAov.missing).toContain("Takeaway average order value");
    const blankOptional = calculateFinance(simple({ fixed: { ...simple().fixed, software: NaN } }));
    expect(blankOptional.ok).toBe(true);
    expect(blankOptional.warnings.join(" ")).toMatch(/Software subscriptions/);
  });

  it("6. different channel mixes: weighted contribution and separate channel margins", () => {
    const f = simple({
      aggregatorPct: 25,
      channels: {
        dine_in: { sharePct: 0, aov: NaN, packaging: NaN, discountPct: NaN },
        takeaway: { sharePct: 60, aov: 200, packaging: 10, discountPct: 0 },
        direct_delivery: { sharePct: 0, aov: NaN, packaging: NaN, discountPct: NaN },
        aggregator: { sharePct: 40, aov: 200, packaging: 10, discountPct: 10 },
      },
    });
    const r = calculateFinance(f);
    const agg = r.channels.find((c) => c.channel === "aggregator")!;
    // 200 − discount 20 − food 60 − packaging 10 − 25% of (200 − 20) = 45 → 65
    expect(agg.platform).toBeCloseTo(45, 6);
    expect(agg.contribution).toBeCloseTo(65, 6);
    expect(r.contributionPerOrder).toBeCloseTo(0.6 * 130 + 0.4 * 65, 6);
    // Shares that don't add up to 100 are scaled, with a warning.
    const odd = calculateFinance({ ...f, channels: { ...f.channels, takeaway: { ...f.channels.takeaway, sharePct: 30 }, aggregator: { ...f.channels.aggregator, sharePct: 20 } } });
    expect(odd.contributionPerOrder).toBeCloseTo(r.contributionPerOrder, 6);
    expect(odd.warnings.join(" ")).toMatch(/scaled to 100%/);
  });

  it("GST-inclusive prices are converted to net revenue", () => {
    const f = simple({ pricesIncludeGst: true, gstPct: 5, channels: { ...simple().channels, takeaway: { sharePct: 100, aov: 210, packaging: 0, discountPct: 0 } }, foodCostPct: 0 });
    const c = channelResult("takeaway", f.channels.takeaway, f, 1);
    expect(c.net).toBeCloseTo(200, 6);
    expect(calculateFinance(f).monthlyBilling).toBeCloseTo(210 * 3000, 6);
    expect(calculateFinance(f).monthlySales).toBeCloseTo(200 * 3000, 6);
  });

  it("7. delivery commission changes move the result in the right direction", () => {
    const f = simple({ aggregatorPct: 20, channels: { ...simple().channels, takeaway: { ...simple().channels.takeaway, sharePct: 50 }, aggregator: { sharePct: 50, aov: 200, packaging: 10, discountPct: 0 } } });
    const s = sensitivity(f);
    const results = s.aggregator.map((p) => p.result);
    for (let i = 1; i < results.length; i++) expect(results[i]!).toBeLessThan(results[i - 1]!);
    // +5 points of commission on 1,500 aggregator orders of ₹200 = ₹15,000 a month.
    expect(results[0]! - results[results.length - 1]!).toBeCloseTo(0.1 * 200 * 1500, 4);
  });

  it("8. operating days change monthly totals and break-even", () => {
    const r26 = calculateFinance(simple({ daysPerMonth: 26 }));
    const r30 = calculateFinance(simple({ daysPerMonth: 30 }));
    expect(r26.monthlyOrders).toBe(2600);
    expect(r26.breakEven.kind === "orders" && r30.breakEven.kind === "orders" && r26.breakEven.perDay > r30.breakEven.perDay).toBe(true);
    expect(calculateFinance(simple({ daysPerMonth: 0 })).missing).toContain("Operating days per month (1–31)");
  });

  it("13. conservative, base and optimistic scenarios", () => {
    const f = simple({ scenarios: { conservative: { ordersPerDay: 70, aovChangePct: -10, foodCostDelta: 2, aggregatorDelta: 0, rentChangePct: 10 }, optimistic: { ordersPerDay: 130, aovChangePct: 5, foodCostDelta: 0, aggregatorDelta: 0, rentChangePct: 0 } } });
    const s = scenarios(f);
    expect(s.base.operatingResult).toBeCloseTo(calculateFinance(f).operatingResult, 6);
    expect(s.conservative.operatingResult).toBeLessThan(s.base.operatingResult);
    expect(s.optimistic.operatingResult).toBeGreaterThan(s.base.operatingResult);
    const c = applyScenario(f, f.scenarios.conservative);
    expect(c.channels.takeaway.aov).toBeCloseTo(180, 6);
    expect(c.fixed.rent).toBeCloseTo(55000, 6);
    expect(c.foodCostPct).toBe(32);
  });

  it("rent and order sensitivity and the tornado are consistent with the base", () => {
    const f = simple();
    const s = sensitivity(f);
    expect(s.rent[0]!.result).toBeCloseTo(s.base, 6);
    expect(s.rent[3]!.result).toBeCloseTo(s.base - 15000, 6);
    expect(s.orders.find((o) => o.change === 0)!.result).toBeCloseTo(s.base, 6);
    // ±20% AOV moves contribution by ₹28 × 3,000 orders; ±20% orders by ₹130 × 600.
    expect(s.tornado[0]!.label).toBe("Average order value");
    expect(s.tornado[1]!.label).toBe("Orders per day");
  });

  it("cash curve and ramp-up funding", () => {
    expect(cashCurve(100, 50, 20, 0, 3)).toEqual([-100, -70, -40, -10]);
    const r = calculateFinance(simple({ rampMonths: 3 }));
    // Month 1: 130×3000/3 − 150,000 = −20,000; month 2: +110,000 → low point −20,000.
    expect(r.rampFunding).toBeCloseTo(20000, 6);
    expect(r.paybackWithRampMonths).toBeGreaterThan(0);
  });
});

describe("FormatFit", () => {
  it("compares formats on their own assumptions and never just picks the cheapest", () => {
    const a = sampleAnalysis();
    const list = compareFormats(a);
    expect(list).toHaveLength(5);
    const dine = list.find((r) => r.id === "dine_in")!;
    expect(dine.status).toBe("not_feasible"); // setup above the ₹32 lakh budget
    expect(dine.reasons[0]).toMatch(/more than your budget/);
    const counter = list.find((r) => r.id === "counter")!;
    // The counter is the cheapest format but a weak fit for a burger kitchen.
    expect(counter.setupInvestment).toBe(Math.min(...list.map((r) => r.setupInvestment)));
    expect(list[0]!.id).not.toBe("counter");
    expect(counter.constraints.join(" ")).toMatch(/cooking equipment/);
    for (const r of list) expect(r.reasons.length).toBeGreaterThan(0);
  });

  it("flags break-even above capacity as not feasible", () => {
    const a = sampleAnalysis();
    a.formats.counter.capacityPerDay = 20;
    expect(evaluateFormat(a, "counter").status).toBe("not_feasible");
  });
});

describe("SiteDNA scoring", () => {
  it("9. custom weights change the weighted score", () => {
    const a = sampleAnalysis();
    const before = scoreSite(a, a.sites[1]!).score!;
    a.weights = { customer: 0, financial: 100, access: 0, competition: 0, delivery: 0, infrastructure: 0 };
    const after = scoreSite(a, a.sites[1]!);
    expect(after.score).toBe(after.criteria.find((c) => c.id === "financial")!.score);
    expect(after.score).not.toBe(before);
  });

  it("10. missing evidence makes the score provisional or incomplete, never zero", () => {
    const a = sampleAnalysis();
    const s = { ...a.sites[0]!, visibility: NaN, accessibility: NaN, parking: NaN };
    const r = scoreSite(a, s);
    expect(r.criteria.find((c) => c.id === "access")!.score).toBeNull();
    expect(r.criteria.find((c) => c.id === "access")!.evidence).toBe("missing");
    expect(r.state).toBe("provisional");
    expect(r.completeness).toBe(85);
    const blank = scoreSite(emptyAnalysis(), emptyAnalysis().sites[0]!);
    expect(blank.state).toBe("incomplete");
    expect(blank.score).toBeNull();
  });

  it("11. a critical premises blocker blocks the site", () => {
    const a = sampleAnalysis();
    const c = scoreSite(a, a.sites[2]!);
    expect(c.blocked).toBe(true);
    expect(c.recommendation).toMatch(/Blocked/);
  });

  it("12. ranks multiple shortlisted locations, blocked last", () => {
    const a = sampleAnalysis();
    const ranked = rankSites(a);
    expect(ranked.map((r) => r.id)).toEqual(["site-a", "site-b", "site-c"]);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score!);
  });

  it("delivery is not scored when no delivery is planned, and weights rescale", () => {
    const a = sampleAnalysis();
    a.profile.channels = ["takeaway"];
    const r = scoreSite(a, a.sites[0]!);
    const d = r.criteria.find((c) => c.id === "delivery")!;
    expect(d.applicable).toBe(false);
    expect(r.criteria.reduce((s, c) => s + c.weight, 0)).toBeCloseTo(100, 6);
  });

  it("competition score rewards some competition over none or too much", () => {
    expect(competitionScore(2)).toBeGreaterThan(competitionScore(0));
    expect(competitionScore(2)).toBeGreaterThan(competitionScore(12));
  });
});

describe("DaypartDNA", () => {
  it("finds peaks from entered counts and plans research for gaps", () => {
    const a = sampleAnalysis();
    const siteA = analyzeDayparts(a)[0]!;
    expect(siteA.peaks).toEqual(["lunch", "evening"]);
    expect(siteA.fieldPlan[0]!).toMatch(/fictional example/);
    const blank = analyzeDayparts(emptyAnalysis())[0]!;
    expect(blank.peaks).toEqual([]);
    expect(blank.missing).toHaveLength(5);
    expect(blank.fieldPlan.join(" ")).toMatch(/Count target customers/);
  });
});

describe("No-Go Engine", () => {
  it("sample: high-risk because working capital doesn't cover the ramp-up", () => {
    const a = sampleAnalysis();
    const fin = calculateFinance(a.finance);
    const r = runNoGo(a, a.sites[0]!, "high_street", fin);
    expect(r.verdict).toBe("high_risk");
    expect(r.reasons.join(" ")).toMatch(/Working capital/);
    expect(checklistText(r, "UrbanBite Burgers", "1 Jan 2026")).toMatch(/\[ \] FAILED: Working capital covers the ramp-up/);
  });

  it("blocks on a critical operational failure", () => {
    const a = sampleAnalysis();
    const r = runNoGo(a, a.sites[2]!, "kiosk", calculateFinance(a.finance));
    expect(r.verdict).toBe("blocked");
  });

  it("blocks when each order loses money", () => {
    const a = sampleAnalysis();
    a.finance.foodCostPct = 99;
    expect(runNoGo(a, a.sites[0]!, "high_street", calculateFinance(a.finance)).verdict).toBe("blocked");
  });

  it("asks for evidence when nothing failed but items are unknown, and proceeds only when all pass", () => {
    const a = sampleAnalysis();
    a.finance.investment.workingCapital = 600000;
    a.profile.budget = 4000000;
    let r = runNoGo(a, a.sites[0]!, "high_street", calculateFinance(a.finance));
    expect(r.verdict).toBe("evidence");
    // Answer everything positively.
    const s = { ...a.sites[0]!, limitations: "", daypartSource: "field" as const, infra: Object.fromEntries(Object.keys(a.sites[0]!.infra).map((k) => [k, "yes"])) as typeof a.sites[0]["infra"] };
    a.execution = { ...a.execution, kitchenTrial: "yes", suppliers: "yes" };
    a.experiments = a.experiments.map((e) => (e.type === "survey" ? { ...e, status: "done", interest: 52 } : e));
    r = runNoGo(a, s, "high_street", calculateFinance(a.finance));
    expect(r.verdict).toBe("proceed");
    expect(r.headline).toMatch(/not an approval/);
  });
});

describe("DemandProof and TractionLoop", () => {
  it("separates interest from purchases and computes CAC", () => {
    const e = { ...emptyExperiment("ads", "x"), status: "done" as const, interest: 900, enquiries: 0, purchases: 0, spend: 5000, target: 25 };
    const r = evaluateExperiment(e, 150);
    expect(r.signal).toBe("interest_only");
    expect(r.cac).toBeNull();
    expect(r.targetMet).toBe(false);
    const p = evaluateExperiment({ ...e, purchases: 40, enquiries: 80, revenue: 12000 }, 150);
    expect(p.signal).toBe("purchases");
    expect(p.cac).toBe(125);
    expect(p.conversionPct).toBe(50);
    expect(p.contributionAfterCost).toBe(40 * 150 - 5000);
    expect(sampleSizeForShare(10)).toBe(97);
  });

  it("links the launch budget to contribution per order", () => {
    const a = sampleAnalysis();
    const t = buildTraction(a, 150, "high_street");
    expect(t.affordableCac).toBe(450);
    expect(t.targetCac).toBe(225);
    expect(t.customerGoal).toBe(Math.ceil(60000 / 225));
    expect(t.weeks.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    expect(t.weeks.reduce((s, w) => s + w.budget, 0)).toBeCloseTo(60000, 6);
    expect(t.weeks[0]!.tactics.some((x) => x.id === "office")).toBe(true);
    const none = buildTraction(a, -10, "high_street");
    expect(none.affordableCac).toBeNull();
    expect(none.warnings[0]!).toMatch(/no contribution/);
  });
});

describe("Report, saving and editing", () => {
  it("builds the full sample report", () => {
    const r = buildReport(sampleAnalysis(), new Date("2026-11-16"));
    expect(r.kpis).toHaveLength(7);
    expect(r.best?.id).toBe("site-a");
    expect(r.preferred?.id).toBe("high_street");
    expect(r.nogo.verdict).toBe("high_risk");
    expect(r.nextSteps[0]!.priority).toBe("high");
    expect(r.summary.join(" ")).toMatch(/UrbanBite Burgers/);
  });

  it("16. saved sessions restore exactly, NaN stays missing", () => {
    const a = sampleAnalysis();
    a.finance.fixed.software = NaN;
    const back = parseAnalysisJson(serialize(a));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(Number.isNaN(back.analysis.finance.fixed.software)).toBe(true);
    expect(buildReport(back.analysis, new Date("2026-11-16")).finance.operatingResult).toBeCloseTo(buildReport(a, new Date("2026-11-16")).finance.operatingResult, 6);
    expect(back.analysis.sites.map((s) => s.id)).toEqual(["site-a", "site-b", "site-c"]);
  });

  it("rejects foreign files and drops malformed fields on import", () => {
    expect(parseAnalysisJson("{}").ok).toBe(false);
    expect(parseAnalysisJson("not json").ok).toBe(false);
    const a = normalizeAnalysis({ version: 1, profile: { category: "spaceship", audiences: ["office", "aliens"], aov: "abc" }, sites: [{ format: "boat", infra: { power: "maybe" } }] });
    expect(a.profile.category).toBe("other");
    expect(a.profile.audiences).toEqual(["office"]);
    expect(Number.isNaN(a.profile.aov)).toBe(true);
    expect(a.sites[0]!.format).toBe("high_street");
    expect(a.sites[0]!.infra.power).toBe("unknown");
  });

  it("17. editing an input recalculates every dependent output", () => {
    const a = sampleAnalysis();
    const before = buildReport(a);
    a.finance.fixed.rent = 160000;
    const after = buildReport(a);
    expect(after.finance.fixedMonthly).toBe(before.finance.fixedMonthly + 50000);
    expect(after.finance.breakEven.kind === "orders" && before.finance.breakEven.kind === "orders" && after.finance.breakEven.perDay > before.finance.breakEven.perDay).toBe(true);
    expect(after.kpis[2]!.value).not.toBe(before.kpis[2]!.value);
  });
});

describe("15. PDF report", () => {
  it("renders every section with the same numbers as the dashboard", async () => {
    const { jsPDF } = await import("jspdf");
    const { renderQsrReport, pdfText } = await import("@/lib/qsr-compass/report-pdf");
    const a = sampleAnalysis();
    const r = buildReport(a, new Date("2026-11-16"));
    const doc = renderQsrReport(jsPDF, a, r, { compress: false });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(4);
    const raw = doc.output();
    for (const s of ["Your QSR Expansion Intelligence Report", "Executive summary", "FormatFit comparison", "Location comparison", "Financial feasibility", "No-Go Engine", "Demand validation plan", "30-day traction strategy", "Final next steps", "HIGH-RISK - REASSESS", "Rs 4,19,000", "95 / day"])
      expect(raw).toContain(s);
    expect(pdfText("₹1,000 — ok")).toBe("Rs 1,000 - ok");
  });
});
