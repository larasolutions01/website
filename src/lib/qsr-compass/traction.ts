/**
 * TractionLoop — a rule-based 30-day launch plan. Tactics are chosen from the
 * concept, customers, channels and objectives; budgets and goals are tied to
 * the contribution per order, so marketing is judged by what it earns back.
 * No campaign results are invented — the plan gives targets and how to measure.
 */
import { isNum } from "./finance";
import type { Analysis, Audience, Channel, FormatId, Objective } from "./types";

export interface Tactic {
  id: string;
  week: 1 | 2 | 3 | 4;
  name: string;
  how: string;
  measure: string;
  paid: boolean;
  budget: number;
}

interface Rule {
  id: string;
  week: 1 | 2 | 3 | 4;
  name: string;
  how: string;
  measure: string;
  paid: boolean;
  when: (ctx: Ctx) => boolean;
}

interface Ctx {
  audiences: Audience[];
  channels: Channel[];
  objectives: Objective[];
  format: FormatId;
  budget: number;
}

const has = <T,>(xs: T[], ...ys: T[]) => ys.some((y) => xs.includes(y));
const walkIn = (c: Ctx) => has(c.channels, "dine_in", "takeaway") && c.format !== "cloud_kitchen";
const deliveryOn = (c: Ctx) => has(c.channels, "aggregator", "direct_delivery");

const RULES: Rule[] = [
  // Week 1 — awareness
  { id: "gbp", week: 1, paid: false, name: "Google Business Profile", how: "Claim and complete the listing: exact pin, hours, menu, real photos, phone. Post the opening date.", measure: "Profile views, direction requests and calls per day.", when: (c) => walkIn(c) },
  { id: "social", week: 1, paid: true, name: "Hyperlocal social posts and ads", how: "Short videos of the food being made; run ads only within 2–3 km of the outlet.", measure: "Reach inside the radius and offer-code redemptions (not just views).", when: () => true },
  { id: "office", week: 1, paid: true, name: "Nearby office partnerships", how: "Offer HR or admin teams a tasting box and a staff lunch code for the first month.", measure: "Orders using each office's code.", when: (c) => has(c.audiences, "office") || has(c.objectives, "weekday_lunch") },
  { id: "college", week: 1, paid: true, name: "College-area campaign", how: "Work with student clubs or events (with permission); a student-ID offer for weekday afternoons.", measure: "Student-offer redemptions per day.", when: (c) => has(c.audiences, "students") },
  { id: "society", week: 1, paid: true, name: "Residential community promotion", how: "With the committee's permission: a notice-board flyer, a stall at a society event, and a society-only code.", measure: "Orders per society code.", when: (c) => has(c.audiences, "residential", "families") },
  { id: "commuter", week: 1, paid: true, name: "Commuter visibility", how: "Clear signage and a grab-and-go combo for rush hours; flyers only where permitted.", measure: "Rush-hour orders compared with the rest of the day.", when: (c) => has(c.audiences, "commuters") },
  { id: "listing", week: 1, paid: false, name: "Delivery app listing", how: "Professional photos, a short menu with clear names, accurate prep times, and correct delivery radius.", measure: "Menu-page views to orders (conversion) on the app dashboard.", when: (c) => has(c.channels, "aggregator") },
  // Week 2 — first purchases
  { id: "intro", week: 2, paid: true, name: "Introductory offer", how: "One clear first-order offer with a different code for each channel, so you can see which works. Set an end date.", measure: "First orders per code and the contribution left after the discount.", when: () => true },
  { id: "sampling", week: 2, paid: true, name: "Sampling at the outlet", how: "Bite-size samples of the hero item at peak footfall times.", measure: "Samples given vs same-day purchases.", when: (c) => walkIn(c) },
  { id: "creator", week: 2, paid: true, name: "Local food creator visit", how: "Invite one or two local creators whose followers live nearby; ask them to disclose the partnership.", measure: "Orders using the creator's code within 7 days.", when: (c) => c.budget >= 20000 },
  { id: "lunchtrial", week: 2, paid: true, name: "Office lunch trial", how: "A bulk lunch order for one office at a trial price, with a feedback card.", measure: "Repeat orders from that office within 2 weeks.", when: (c) => has(c.audiences, "office") && has(c.objectives, "weekday_lunch", "first_customers") },
  { id: "delivery_offer", week: 2, paid: true, name: "Delivery and takeaway offer", how: "Free delivery or a combo upgrade above a minimum order value that still leaves contribution.", measure: "Delivery orders and average order value during the offer.", when: (c) => deliveryOn(c) || has(c.objectives, "delivery") },
  // Week 3 — repeat
  { id: "whatsapp", week: 3, paid: false, name: "Opt-in WhatsApp list", how: "Ask at billing if customers want weekly menu updates on WhatsApp; only message people who said yes, and make opting out easy.", measure: "Opt-ins per day and orders from WhatsApp messages.", when: () => true },
  { id: "loyalty", week: 3, paid: true, name: "Simple loyalty reward", how: "A stamp card or digital punch card — e.g. a free side on the 5th order.", measure: "Share of customers who come back within 30 days.", when: (c) => walkIn(c) || has(c.objectives, "repeat") },
  { id: "referral", week: 3, paid: true, name: "Referral programme", how: "Give a small reward to both the referrer and the friend on the friend's first paid order.", measure: "Referred first orders and their cost per customer.", when: (c) => has(c.objectives, "repeat", "first_customers") || c.budget >= 15000 },
  { id: "reorder", week: 3, paid: true, name: "Delivery reorder offers", how: "Use the app's repeat-customer offer tools sparingly, aimed at people who ordered once.", measure: "Repeat-customer share on the app dashboard.", when: (c) => has(c.channels, "aggregator") },
  { id: "evening", week: 3, paid: true, name: "Evening and weekend specials", how: "A family or share-size bundle on evenings and weekends.", measure: "Evening and weekend orders compared with week 1.", when: (c) => has(c.objectives, "evenings") || has(c.audiences, "families", "residential") },
  // Week 4 — optimise
  { id: "measure", week: 4, paid: false, name: "Measure and cut", how: "Work out cost per first order for each tactic and stop any that cost more than the affordable limit.", measure: "Cost per new customer, repeat rate and contribution by channel.", when: () => true },
  { id: "reviews", week: 4, paid: false, name: "Ask for honest reviews", how: "Ask satisfied customers to review you on Google or the delivery app. Never buy or incentivise fake reviews.", measure: "Number of reviews and average rating.", when: () => true },
];

const WEEK_SHARE: Record<1 | 2 | 3 | 4, number> = { 1: 0.3, 2: 0.4, 3: 0.2, 4: 0.1 };
export const WEEK_TITLE: Record<1 | 2 | 3 | 4, string> = { 1: "Week 1 — Awareness", 2: "Week 2 — First purchases", 3: "Week 3 — Repeat purchases", 4: "Week 4 — Optimise" };

export interface TractionPlan {
  budget: number;
  weeks: { week: 1 | 2 | 3 | 4; title: string; budget: number; tactics: Tactic[] }[];
  contributionPerOrder: number;
  ordersPerCustomer: number;
  /** Most you can spend to win a customer and break even over 90 days. */
  affordableCac: number | null;
  /** Half the affordable CAC — leaves room for profit. */
  targetCac: number | null;
  /** New customers the budget should win at the target CAC. */
  customerGoal: number | null;
  /** New customers needed just to earn the budget back in 90 days. */
  breakEvenCustomers: number | null;
  /** Contribution after marketing if the customer goal is met. */
  contributionAfterMarketing: number | null;
  warnings: string[];
  indicators: string[];
}

export function buildTraction(a: Analysis, contributionPerOrder: number, format: FormatId): TractionPlan {
  const t = a.traction;
  const budget = isNum(t.budget) && t.budget > 0 ? t.budget : 0;
  const ctx: Ctx = { audiences: a.profile.audiences, channels: a.profile.channels, objectives: t.objectives, format, budget };
  const picked = RULES.filter((r) => r.when(ctx));
  const weeks = ([1, 2, 3, 4] as const).map((w) => {
    const rules = picked.filter((r) => r.week === w);
    const paid = rules.filter((r) => r.paid);
    const wBudget = budget * WEEK_SHARE[w];
    // Week 4 is measurement — its share is a reserve for the tactics that work.
    const each = paid.length ? wBudget / paid.length : 0;
    return {
      week: w,
      title: WEEK_TITLE[w],
      budget: wBudget,
      tactics: rules.map((r) => ({ id: r.id, week: w, name: r.name, how: r.how, measure: r.measure, paid: r.paid, budget: r.paid ? each : 0 })),
    };
  });
  const n = isNum(t.ordersPerCustomer90) && t.ordersPerCustomer90 > 0 ? t.ordersPerCustomer90 : 0;
  const c = contributionPerOrder;
  const warnings: string[] = [];
  const affordableCac = c > 0 && n > 0 ? c * n : null;
  const targetCac = affordableCac !== null ? affordableCac / 2 : null;
  const customerGoal = targetCac && budget > 0 ? Math.ceil(budget / targetCac) : null;
  const breakEvenCustomers = affordableCac && budget > 0 ? Math.ceil(budget / affordableCac) : null;
  const contributionAfterMarketing = customerGoal !== null && affordableCac !== null ? customerGoal * affordableCac - budget : null;
  if (!(c > 0)) warnings.push("Each order currently makes no contribution, so no marketing spend can pay itself back. Fix unit economics first.");
  if (!n) warnings.push("Enter how many orders a new customer may place in 90 days to set an affordable cost per customer.");
  if (!budget) warnings.push("Enter a launch marketing budget to split it across the four weeks.");
  if (week4Reserve(weeks)) warnings.push("Week 4's budget is a reserve — put it behind whichever tactic had the lowest cost per first order.");
  return {
    budget,
    weeks,
    contributionPerOrder: c,
    ordersPerCustomer: n,
    affordableCac,
    targetCac,
    customerGoal,
    breakEvenCustomers,
    contributionAfterMarketing,
    warnings,
    indicators: [
      "Share of first-time customers who order again within 30 days",
      "Average orders per customer after 30 and 90 days",
      "Cost per first order, by tactic and code",
      "Contribution per order by channel after discounts",
      "WhatsApp opt-ins (with consent) and orders they bring",
      "Number of reviews and average rating",
    ],
  };
}

const week4Reserve = (weeks: { week: number; tactics: Tactic[]; budget: number }[]) => {
  const w4 = weeks.find((w) => w.week === 4);
  return Boolean(w4 && w4.budget > 0 && !w4.tactics.some((t) => t.paid));
};
