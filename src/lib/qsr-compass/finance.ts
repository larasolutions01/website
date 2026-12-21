/**
 * ProfitGate — the restaurant feasibility arithmetic. Pure and deterministic:
 * the same inputs always give the same numbers, and every number traces back
 * to an input. Results are operating estimates under the visitor's assumptions,
 * not audited profit.
 */
import { CHANNELS, CHANNEL_ORDER } from "./options";
import type { Channel, ChannelRow, Finance, ScenarioInput } from "./types";

export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const or0 = (v: number) => (isNum(v) ? v : 0);

export interface ChannelResult {
  channel: Channel;
  /** Share of orders after normalising the mix to 100%. */
  share: number;
  gross: number;
  net: number;
  discount: number;
  food: number;
  packaging: number;
  platform: number;
  paymentFee: number;
  delivery: number;
  labor: number;
  other: number;
  variable: number;
  contribution: number;
  /** Contribution as % of net order value. */
  marginPct: number;
}

export interface CostLine {
  key: string;
  label: string;
  value: number;
}

export type BreakEven = { kind: "orders"; perDay: number } | { kind: "none"; reason: "no_contribution" } | { kind: "zero"; reason: "no_fixed_costs" };

export interface FinanceResult {
  ok: boolean;
  missing: string[];
  warnings: string[];
  channels: ChannelResult[];
  shareTotal: number;
  netPerOrder: number;
  variablePerOrder: number;
  contributionPerOrder: number;
  marginPct: number;
  monthlyOrders: number;
  /** What customers pay, including GST. */
  monthlyBilling: number;
  /** Net of GST. */
  monthlySales: number;
  monthlyVariable: number;
  monthlyContribution: number;
  fixedMonthly: number;
  fixedLines: CostLine[];
  operatingResult: number;
  breakEven: BreakEven;
  /** Orders a day needed to reach the target operating result (null when contribution ≤ 0). */
  targetOrdersPerDay: number | null;
  investment: {
    /** Equipment, interiors, inventory, launch marketing, other — money spent to open. */
    setupSpend: number;
    deposit: number;
    workingCapital: number;
    totalCash: number;
    lines: CostLine[];
  };
  /** Months for steady operating results to repay the setup spend (null if results ≤ 0). */
  paybackMonths: number | null;
  /** Same, including the ramp-up months (null if not within 60 months). */
  paybackWithRampMonths: number | null;
  /** Losses to fund while building up to the expected orders (≥ 0). */
  rampFunding: number;
  /** Cumulative cash from opening day (−setup spend), month 0…24. */
  cashCurve: number[];
  /** Monthly cost by type, for the cost-composition chart. */
  composition: CostLine[];
}

export function channelResult(channel: Channel, row: ChannelRow, f: Finance, share: number): ChannelResult {
  const gross = or0(row.aov);
  const gst = f.pricesIncludeGst ? or0(f.gstPct) / 100 : 0;
  const net = gross / (1 + gst);
  const discount = (net * or0(row.discountPct)) / 100;
  const afterDiscount = net - discount;
  const food = (net * or0(f.foodCostPct)) / 100;
  const platform = channel === "aggregator" ? (afterDiscount * or0(f.aggregatorPct)) / 100 : 0;
  const paymentFee = channel === "aggregator" ? 0 : (afterDiscount * or0(f.paymentFeePct)) / 100;
  const delivery = channel === "direct_delivery" ? or0(f.deliveryCostPerOrder) : 0;
  const packaging = or0(row.packaging);
  const labor = or0(f.laborPerOrder);
  const other = or0(f.otherPerOrder);
  const variable = discount + food + packaging + platform + paymentFee + delivery + labor + other;
  const contribution = net - variable;
  return {
    channel,
    share,
    gross,
    net,
    discount,
    food,
    packaging,
    platform,
    paymentFee,
    delivery,
    labor,
    other,
    variable,
    contribution,
    marginPct: net > 0 ? (contribution / net) * 100 : 0,
  };
}

const FIXED_LABELS: Record<keyof Finance["fixed"], string> = {
  rent: "Rent",
  maintenance: "Maintenance / CAM",
  salaries: "Salaries",
  utilities: "Utilities",
  software: "Software subscriptions",
  licences: "Licences & compliance",
  marketing: "Marketing",
  other: "Other fixed costs",
};
const REQUIRED_FIXED: (keyof Finance["fixed"])[] = ["rent", "salaries", "utilities"];

const INVEST_LABELS: Record<keyof Finance["investment"], string> = {
  deposit: "Security deposit (recoverable)",
  equipment: "Kitchen equipment",
  interiors: "Interiors & fit-out",
  inventory: "Initial inventory",
  launchMarketing: "Launch marketing",
  workingCapital: "Working capital reserve",
  other: "Other opening costs",
};

/** Contribution per order across a channel mix (shares in %, any total > 0). */
export function mixContribution(f: Finance, mix: Record<Channel, number>) {
  const active = CHANNEL_ORDER.filter((c) => or0(mix[c]) > 0);
  const total = active.reduce((s, c) => s + mix[c], 0);
  const rows = active.map((c) => channelResult(c, f.channels[c], f, total > 0 ? mix[c] / total : 0));
  const sum = (k: "net" | "variable" | "contribution" | "gross") => rows.reduce((s, r) => s + r.share * r[k], 0);
  return { rows, total, gross: sum("gross"), net: sum("net"), variable: sum("variable"), contribution: sum("contribution") };
}

export function breakEvenOf(fixedMonthly: number, contributionPerOrder: number, days: number): BreakEven {
  if (fixedMonthly <= 0) return { kind: "zero", reason: "no_fixed_costs" };
  if (!(contributionPerOrder > 0) || !(days > 0)) return { kind: "none", reason: "no_contribution" };
  return { kind: "orders", perDay: fixedMonthly / (contributionPerOrder * days) };
}

export function calculateFinance(f: Finance): FinanceResult {
  const missing: string[] = [];
  const warnings: string[] = [];
  if (!(f.ordersPerDay >= 0) || !isNum(f.ordersPerDay)) missing.push("Expected orders per day");
  if (!(f.daysPerMonth > 0 && f.daysPerMonth <= 31)) missing.push("Operating days per month (1–31)");
  if (!isNum(f.foodCostPct)) missing.push("Ingredient cost %");
  if (f.pricesIncludeGst && !isNum(f.gstPct)) missing.push("GST rate");

  const mix = Object.fromEntries(CHANNEL_ORDER.map((c) => [c, or0(f.channels[c].sharePct)])) as Record<Channel, number>;
  const shareTotal = CHANNEL_ORDER.reduce((s, c) => s + mix[c], 0);
  if (shareTotal <= 0) missing.push("Sales channel mix (share of orders)");
  for (const c of CHANNEL_ORDER) {
    if (mix[c] > 0 && !(f.channels[c].aov > 0)) missing.push(`${CHANNELS[c]} average order value`);
  }
  if (mix.aggregator > 0 && !isNum(f.aggregatorPct)) missing.push("Aggregator deduction %");
  for (const k of REQUIRED_FIXED) if (!isNum(f.fixed[k])) missing.push(FIXED_LABELS[k]);
  if (shareTotal > 0 && Math.abs(shareTotal - 100) > 0.5) warnings.push(`Channel shares add up to ${Math.round(shareTotal)}%, so they were scaled to 100%.`);
  const blankOptional = (Object.keys(FIXED_LABELS) as (keyof Finance["fixed"])[]).filter((k) => !REQUIRED_FIXED.includes(k) && !isNum(f.fixed[k]));
  if (blankOptional.length) warnings.push(`Counted as ₹0 because they are blank: ${blankOptional.map((k) => FIXED_LABELS[k]).join(", ")}.`);
  if (or0(f.foodCostPct) > 60) warnings.push("Ingredient cost above 60% of sales leaves very little to cover other costs.");

  const m = mixContribution(f, mix);
  const days = or0(f.daysPerMonth);
  const orders = or0(f.ordersPerDay);
  const monthlyOrders = orders * days;
  const fixedLines = (Object.keys(FIXED_LABELS) as (keyof Finance["fixed"])[]).map((k) => ({ key: k, label: FIXED_LABELS[k], value: or0(f.fixed[k]) }));
  const fixedMonthly = fixedLines.reduce((s, l) => s + l.value, 0);
  const monthlyContribution = m.contribution * monthlyOrders;
  const operatingResult = monthlyContribution - fixedMonthly;
  const breakEven = breakEvenOf(fixedMonthly, m.contribution, days);
  const target = or0(f.targetResult);
  const targetOrdersPerDay = m.contribution > 0 && days > 0 ? (fixedMonthly + target) / (m.contribution * days) : null;

  const inv = f.investment;
  const lines = (Object.keys(INVEST_LABELS) as (keyof Finance["investment"])[]).map((k) => ({ key: k, label: INVEST_LABELS[k], value: or0(inv[k]) }));
  const setupSpend = or0(inv.equipment) + or0(inv.interiors) + or0(inv.inventory) + or0(inv.launchMarketing) + or0(inv.other);
  const deposit = or0(inv.deposit);
  const workingCapital = or0(inv.workingCapital);

  const paybackMonths = operatingResult > 0 && setupSpend > 0 ? setupSpend / operatingResult : operatingResult > 0 ? 0 : null;
  const curve = cashCurve(setupSpend, m.contribution * orders * days, fixedMonthly, or0(f.rampMonths), 24);
  const ext = cashCurve(setupSpend, m.contribution * orders * days, fixedMonthly, or0(f.rampMonths), 60);
  const payIdx = ext.findIndex((v, i) => i > 0 && v >= 0);
  let cum = 0;
  let low = 0;
  for (let i = 1; i < ext.length; i++) {
    cum = ext[i]! + setupSpend;
    low = Math.min(low, cum);
  }

  const sumRows = (k: keyof Pick<ChannelResult, "food" | "packaging" | "platform" | "paymentFee" | "delivery" | "discount" | "labor" | "other">) =>
    m.rows.reduce((s, r) => s + r.share * r[k], 0) * monthlyOrders;
  const composition: CostLine[] = [
    { key: "food", label: "Ingredients", value: sumRows("food") },
    { key: "packaging", label: "Packaging", value: sumRows("packaging") },
    { key: "platform", label: "Aggregator deductions", value: sumRows("platform") },
    { key: "discount", label: "Discounts", value: sumRows("discount") },
    { key: "payment", label: "Payment fees", value: sumRows("paymentFee") },
    { key: "delivery", label: "Own delivery", value: sumRows("delivery") },
    { key: "labor", label: "Per-order labour & other", value: sumRows("labor") + sumRows("other") },
    { key: "rent", label: "Rent & maintenance", value: or0(f.fixed.rent) + or0(f.fixed.maintenance) },
    { key: "salaries", label: "Salaries", value: or0(f.fixed.salaries) },
    { key: "overheads", label: "Other fixed costs", value: fixedMonthly - or0(f.fixed.rent) - or0(f.fixed.maintenance) - or0(f.fixed.salaries) },
  ];

  return {
    ok: missing.length === 0,
    missing,
    warnings,
    channels: m.rows,
    shareTotal,
    netPerOrder: m.net,
    variablePerOrder: m.variable,
    contributionPerOrder: m.contribution,
    marginPct: m.net > 0 ? (m.contribution / m.net) * 100 : 0,
    monthlyOrders,
    monthlyBilling: m.gross * monthlyOrders,
    monthlySales: m.net * monthlyOrders,
    monthlyVariable: m.variable * monthlyOrders,
    monthlyContribution,
    fixedMonthly,
    fixedLines,
    operatingResult,
    breakEven,
    targetOrdersPerDay,
    investment: { setupSpend, deposit, workingCapital, totalCash: setupSpend + deposit + workingCapital, lines },
    paybackMonths,
    paybackWithRampMonths: payIdx > 0 ? payIdx : null,
    rampFunding: -low,
    cashCurve: curve,
    composition,
  };
}

/**
 * Cumulative cash from opening day: starts at −setup spend; each month adds
 * contribution × ramp − fixed costs. Ramp builds linearly to full volume over
 * `rampMonths` (0 = full volume from month 1).
 */
export function cashCurve(setupSpend: number, fullContribution: number, fixed: number, rampMonths: number, months: number) {
  const out = [-setupSpend];
  let cash = -setupSpend;
  for (let m = 1; m <= months; m++) {
    const ramp = rampMonths > 0 ? Math.min(1, m / rampMonths) : 1;
    cash += fullContribution * ramp - fixed;
    out.push(cash);
  }
  return out;
}

export function applyScenario(f: Finance, s: ScenarioInput): Finance {
  const k = 1 + or0(s.aovChangePct) / 100;
  const channels = Object.fromEntries(CHANNEL_ORDER.map((c) => [c, { ...f.channels[c], aov: f.channels[c].aov * k }])) as Finance["channels"];
  return {
    ...f,
    ordersPerDay: s.ordersPerDay,
    channels,
    foodCostPct: or0(f.foodCostPct) + or0(s.foodCostDelta),
    aggregatorPct: or0(f.aggregatorPct) + or0(s.aggregatorDelta),
    fixed: { ...f.fixed, rent: or0(f.fixed.rent) * (1 + or0(s.rentChangePct) / 100) },
  };
}

export type ScenarioKey = "conservative" | "base" | "optimistic";
export const SCENARIO_LABEL: Record<ScenarioKey, string> = { conservative: "Conservative", base: "Base", optimistic: "Optimistic" };

export function scenarios(f: Finance): Record<ScenarioKey, FinanceResult> {
  return {
    conservative: calculateFinance(applyScenario(f, f.scenarios.conservative)),
    base: calculateFinance(f),
    optimistic: calculateFinance(applyScenario(f, f.scenarios.optimistic)),
  };
}

/** Starting points for the two scenarios, derived from the base case (editable afterwards). */
export function defaultScenarios(ordersPerDay: number): Finance["scenarios"] {
  const o = or0(ordersPerDay);
  return {
    conservative: { ordersPerDay: Math.round(o * 0.7), aovChangePct: -5, foodCostDelta: 2, aggregatorDelta: 2, rentChangePct: 0 },
    optimistic: { ordersPerDay: Math.round(o * 1.25), aovChangePct: 5, foodCostDelta: -1, aggregatorDelta: 0, rentChangePct: 0 },
  };
}

export interface SensitivityPoint {
  label: string;
  change: number;
  result: number;
  breakEven: BreakEven;
}

/** How the monthly operating result moves when one input changes. */
export function sensitivity(f: Finance) {
  const run = (g: Finance) => calculateFinance(g);
  const rent = [0, 10, 20, 30].map((p) => {
    const r = run({ ...f, fixed: { ...f.fixed, rent: or0(f.fixed.rent) * (1 + p / 100) } });
    return { label: `Rent +${p}%`, change: p, result: r.operatingResult, breakEven: r.breakEven };
  });
  const orders = [-30, -20, -10, 0, 10, 20, 30].map((p) => {
    const r = run({ ...f, ordersPerDay: or0(f.ordersPerDay) * (1 + p / 100) });
    return { label: `${p > 0 ? "+" : ""}${p}% orders`, change: p, result: r.operatingResult, breakEven: r.breakEven };
  });
  const aggregator = [-5, -2.5, 0, 2.5, 5].map((p) => {
    const r = run({ ...f, aggregatorPct: Math.max(0, or0(f.aggregatorPct) + p) });
    return { label: `Aggregator ${p > 0 ? "+" : ""}${p} pts`, change: p, result: r.operatingResult, breakEven: r.breakEven };
  });

  // Tornado: each driver ±20% on its own, others at base.
  const base = run(f).operatingResult;
  const scaleAov = (g: Finance, k: number): Finance => ({
    ...g,
    channels: Object.fromEntries(CHANNEL_ORDER.map((c) => [c, { ...g.channels[c], aov: g.channels[c].aov * k }])) as Finance["channels"],
  });
  const drivers: { label: string; low: Finance; high: Finance }[] = [
    { label: "Orders per day", low: { ...f, ordersPerDay: or0(f.ordersPerDay) * 0.8 }, high: { ...f, ordersPerDay: or0(f.ordersPerDay) * 1.2 } },
    { label: "Average order value", low: scaleAov(f, 0.8), high: scaleAov(f, 1.2) },
    { label: "Ingredient cost", low: { ...f, foodCostPct: or0(f.foodCostPct) * 1.2 }, high: { ...f, foodCostPct: or0(f.foodCostPct) * 0.8 } },
    { label: "Rent", low: { ...f, fixed: { ...f.fixed, rent: or0(f.fixed.rent) * 1.2 } }, high: { ...f, fixed: { ...f.fixed, rent: or0(f.fixed.rent) * 0.8 } } },
    { label: "Salaries", low: { ...f, fixed: { ...f.fixed, salaries: or0(f.fixed.salaries) * 1.2 } }, high: { ...f, fixed: { ...f.fixed, salaries: or0(f.fixed.salaries) * 0.8 } } },
    { label: "Aggregator deduction", low: { ...f, aggregatorPct: or0(f.aggregatorPct) * 1.2 }, high: { ...f, aggregatorPct: or0(f.aggregatorPct) * 0.8 } },
  ];
  const tornado = drivers
    .map((d) => ({ label: d.label, low: run(d.low).operatingResult - base, high: run(d.high).operatingResult - base }))
    .sort((a, b) => Math.abs(b.high - b.low) - Math.abs(a.high - a.low));
  return { base, rent, orders, aggregator, tornado };
}

/** Points for a revenue-vs-cost chart: x = orders per day. */
export function breakEvenSeries(f: Finance, r: FinanceResult, maxOrders?: number) {
  const be = r.breakEven.kind === "orders" ? r.breakEven.perDay : 0;
  const top = Math.max(10, maxOrders ?? Math.ceil(Math.max(or0(f.ordersPerDay), be) * 1.5));
  const days = or0(f.daysPerMonth);
  const step = top / 20;
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const o = i * step;
    const sales = r.netPerOrder * o * days;
    const cost = r.fixedMonthly + r.variablePerOrder * o * days;
    pts.push({ orders: o, sales, cost });
  }
  return pts;
}
