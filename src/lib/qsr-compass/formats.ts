/**
 * FormatFit — compares outlet formats on the visitor's own assumptions and
 * explains which ones fit the concept. It never just picks the cheapest.
 */
import { breakEvenOf, isNum, mixContribution, type BreakEven } from "./finance";
import { AUDIENCES, CHANNELS, CHANNEL_ORDER, FORMATS, FORMAT_ORDER } from "./options";
import type { Analysis, Audience, Category, Channel, FormatId } from "./types";

export type FitStatus = "suitable" | "validate" | "not_feasible";
export const FIT_STATUS_LABEL: Record<FitStatus, string> = {
  suitable: "Potentially suitable",
  validate: "Requires further validation",
  not_feasible: "Not feasible under current constraints",
};

export interface FormatResult {
  id: FormatId;
  name: string;
  complete: boolean;
  missing: string[];
  fixedMonthly: number;
  setupInvestment: number;
  contributionPerOrder: number;
  breakEven: BreakEven;
  capacityPerDay: number;
  expectedOrdersPerDay: number;
  /** Break-even as % of daily capacity (null when not finite). */
  breakEvenLoadPct: number | null;
  monthlyResult: number;
  /** Months to repay the setup investment at the expected orders (null if never). */
  paybackMonths: number | null;
  /** Concept fit from audience, cuisine, price and channels: −100…100. */
  fitScore: number;
  status: FitStatus;
  reasons: string[];
  constraints: string[];
}

/** How each target audience tends to buy, by format — heuristics, shown to the visitor as such. */
const AUDIENCE_FIT: Record<Audience, Partial<Record<FormatId, number>>> = {
  students: { high_street: 1, counter: 1, kiosk: 1, cloud_kitchen: 1, dine_in: 0 },
  office: { high_street: 1, counter: 1, kiosk: 0, cloud_kitchen: 1, dine_in: 0 },
  families: { dine_in: 2, kiosk: 1, high_street: 0, cloud_kitchen: 0, counter: -1 },
  residential: { high_street: 1, cloud_kitchen: 1, dine_in: 1, counter: 0, kiosk: -1 },
  commuters: { counter: 2, high_street: 1, kiosk: 0, cloud_kitchen: -1, dine_in: -1 },
  delivery: { cloud_kitchen: 2, high_street: 1, dine_in: 0, counter: -1, kiosk: -1 },
  mixed: { high_street: 1, dine_in: 1, kiosk: 1, cloud_kitchen: 0, counter: 0 },
};

/** Concepts that need a real kitchen line (oven, fryer bank) do not fit a tiny counter. */
const HEAVY_KITCHEN: Category[] = ["pizza", "fried_chicken", "indian_qsr", "burger"];
const COUNTER_FRIENDLY: Category[] = ["tea_snacks", "bakery", "sandwich", "cafe"];

/** The format's channel mix limited to the channels the owner plans to use. */
export function effectiveMix(a: Analysis, id: FormatId): Record<Channel, number> {
  const f = a.formats[id];
  const use = a.profile.channels;
  return Object.fromEntries(CHANNEL_ORDER.map((c) => [c, (use.length === 0 || use.includes(c)) && isNum(f.mix[c]) && f.mix[c] > 0 ? f.mix[c] : 0])) as Record<Channel, number>;
}

export function evaluateFormat(a: Analysis, id: FormatId): FormatResult {
  const f = a.formats[id];
  const p = a.profile;
  const name = FORMATS[id].name;
  const missing: string[] = [];
  const need = (v: number, label: string) => {
    if (!isNum(v)) missing.push(label);
  };
  need(f.rent, "Rent");
  need(f.salaries, "Salaries");
  need(f.setupInvestment, "Setup investment");
  need(f.capacityPerDay, "Daily capacity");
  need(f.expectedOrdersPerDay, "Expected orders per day");
  // Only the channels the owner plans to use carry orders.
  const mix = effectiveMix(a, id);
  const mixTotal = Object.values(mix).reduce((s, v) => s + v, 0);
  if (mixTotal <= 0) missing.push("Channel mix (none of your sales channels is used in this format)");
  for (const c of Object.keys(mix) as Channel[]) if (mix[c] > 0 && !(a.finance.channels[c].aov > 0)) missing.push(`${CHANNELS[c]} order value`);
  if (!isNum(a.finance.foodCostPct)) missing.push("Ingredient cost %");

  const days = a.finance.daysPerMonth;
  const or0 = (v: number) => (isNum(v) ? v : 0);
  const fixedMonthly = or0(f.rent) + or0(f.maintenance) + or0(f.salaries) + or0(f.utilities) + or0(f.otherFixed);
  const m = mixContribution(a.finance, mix);
  const breakEven = breakEvenOf(fixedMonthly, m.contribution, days);
  const capacity = or0(f.capacityPerDay);
  const expected = or0(f.expectedOrdersPerDay);
  const monthlyResult = m.contribution * expected * days - fixedMonthly;
  const setup = or0(f.setupInvestment);
  const paybackMonths = monthlyResult > 0 ? setup / monthlyResult : null;
  const breakEvenLoadPct = breakEven.kind === "orders" && capacity > 0 ? (breakEven.perDay / capacity) * 100 : breakEven.kind === "zero" ? 0 : null;

  // Concept fit.
  const reasons: string[] = [];
  const constraints: string[] = [];
  let fit = 0;
  const audiences = p.audiences.length ? p.audiences : (["mixed"] as Audience[]);
  const good: string[] = [];
  const poor: string[] = [];
  for (const au of audiences) {
    const s = AUDIENCE_FIT[au][id] ?? 0;
    fit += s * 15;
    if (s >= 1) good.push(AUDIENCES[au].toLowerCase());
    if (s < 0) poor.push(AUDIENCES[au].toLowerCase());
  }
  fit = fit / audiences.length;
  if (good.length) reasons.push(`Often suits ${good.join(", ")}.`);
  if (poor.length) reasons.push(`Usually a weaker match for ${poor.join(", ")}.`);

  if (id === "counter" && HEAVY_KITCHEN.includes(p.category)) {
    fit -= 30;
    constraints.push("A compact counter rarely fits the cooking equipment this menu needs — check the kitchen layout first.");
  }
  if (id === "counter" && COUNTER_FRIENDLY.includes(p.category)) {
    fit += 15;
    reasons.push("Simple, fast menus like yours work from a small counter.");
  }
  if (id === "dine_in" && p.price === "premium") {
    fit += 15;
    reasons.push("Premium pricing is easier to support with a sit-down experience.");
  }
  if (id === "cloud_kitchen" && p.price === "budget") {
    fit -= 10;
    constraints.push("Aggregator commission takes a bigger bite out of low-priced orders.");
  }
  // Channels the owner wants vs what the format can offer.
  const wants = (c: Channel) => p.channels.includes(c);
  if (id === "cloud_kitchen" && (wants("dine_in") || wants("takeaway"))) {
    fit -= 20;
    constraints.push(`You plan ${[wants("dine_in") && "dine-in", wants("takeaway") && "takeaway"].filter(Boolean).join(" and ")}; a cloud kitchen has no customer-facing counter.`);
  }
  if ((id === "counter" || id === "high_street") && wants("dine_in")) constraints.push("Little or no seating — dine-in customers may go elsewhere.");
  if (id === "kiosk") constraints.push("Mall rules usually set opening hours, fit-out and sometimes a revenue share — confirm them before comparing.");
  const delivery = mix.aggregator + mix.direct_delivery;
  if (mixTotal > 0 && delivery / mixTotal >= 0.7) constraints.push(`About ${Math.round((delivery / mixTotal) * 100)}% of orders depend on delivery, so ratings and commission rates matter a lot.`);

  // Budget and arithmetic.
  let status: FitStatus = "suitable";
  const block: string[] = [];
  const caution: string[] = [];
  if (missing.length) caution.push(`Missing: ${missing.join(", ")}.`);
  if (breakEven.kind === "none") block.push("Each order loses money or makes nothing after variable costs, so no sales volume covers fixed costs.");
  if (isNum(p.budget) && p.budget > 0 && setup > p.budget) block.push(`Setup investment (${inr(setup)}) is more than your budget (${inr(p.budget)}).`);
  if (breakEven.kind === "orders" && capacity > 0 && breakEven.perDay > capacity) block.push(`Break-even needs ${Math.ceil(breakEven.perDay)} orders a day, more than the ${Math.round(capacity)} this format can serve.`);
  if (breakEven.kind === "orders" && capacity > 0 && breakEven.perDay <= capacity && breakEven.perDay > capacity * 0.6)
    caution.push(`Break-even uses ${Math.round((breakEven.perDay / capacity) * 100)}% of daily capacity — little room for slow days.`);
  if (breakEven.kind === "orders" && expected > 0 && expected < breakEven.perDay)
    caution.push(`Your expected ${Math.round(expected)} orders a day are below break-even (${Math.ceil(breakEven.perDay)}).`);
  if (breakEven.kind === "orders" && expected >= breakEven.perDay && expected < breakEven.perDay * 1.2)
    caution.push("Expected orders are within 20% of break-even — a small shortfall turns the month into a loss.");
  if (isNum(p.budget) && p.budget > 0 && setup <= p.budget && setup > p.budget * 0.85) caution.push("Setup uses more than 85% of your budget, leaving little for working capital.");
  if (fit <= -15) caution.push("The format is a weak match for your customers and menu.");

  if (block.length) status = "not_feasible";
  else if (caution.length) status = "validate";
  if (status === "suitable") reasons.unshift(`Expected orders cover break-even with room to spare${breakEvenLoadPct !== null ? `, using ${Math.round(breakEvenLoadPct)}% of capacity at break-even` : ""}.`);

  return {
    id,
    name,
    complete: missing.length === 0,
    missing,
    fixedMonthly,
    setupInvestment: setup,
    contributionPerOrder: m.contribution,
    breakEven,
    capacityPerDay: capacity,
    expectedOrdersPerDay: expected,
    breakEvenLoadPct,
    monthlyResult,
    paybackMonths,
    fitScore: Math.max(-100, Math.min(100, Math.round(fit))),
    status,
    reasons: [...block, ...caution, ...reasons],
    constraints,
  };
}

const STATUS_RANK: Record<FitStatus, number> = { suitable: 2, validate: 1, not_feasible: 0 };

/** All enabled formats, best-supported first: status, then headroom over break-even, then concept fit. */
export function compareFormats(a: Analysis): FormatResult[] {
  const list = FORMAT_ORDER.filter((id) => a.formats[id].enabled).map((id) => evaluateFormat(a, id));
  const headroom = (r: FormatResult) => (r.breakEven.kind === "orders" && r.breakEven.perDay > 0 ? r.expectedOrdersPerDay / r.breakEven.perDay : r.breakEven.kind === "zero" ? 2 : 0);
  return list.sort((x, y) => STATUS_RANK[y.status] - STATUS_RANK[x.status] || Math.min(headroom(y), 2) - Math.min(headroom(x), 2) || y.fitScore - x.fitScore);
}

export function preferredFormat(results: FormatResult[]): FormatResult | undefined {
  const r = results[0];
  return r && r.status !== "not_feasible" ? r : undefined;
}

export const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
