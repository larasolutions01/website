/**
 * LARA QSR Compass — the analysis a visitor builds, as plain data.
 * Everything here is what the visitor entered (or the fictional sample); the
 * engines in this folder only calculate from it. Missing numbers are NaN, so
 * nothing silently becomes zero.
 */

export type Category = "burger" | "pizza" | "sandwich" | "tea_snacks" | "cafe" | "fried_chicken" | "indian_qsr" | "bakery" | "healthy" | "other";
export type Stage = "first" | "another" | "relocation" | "growth";
export type Audience = "students" | "office" | "families" | "residential" | "commuters" | "delivery" | "mixed";
export type PricePosition = "budget" | "mid" | "premium";
export type Channel = "dine_in" | "takeaway" | "direct_delivery" | "aggregator";
export type Daypart = "breakfast" | "lunch" | "afternoon" | "evening" | "late_night";
export type FormatId = "high_street" | "dine_in" | "kiosk" | "cloud_kitchen" | "counter";
export type Evidence = "verified" | "estimated";
/** A yes/no check the visitor answers; "unknown" until they find out. */
export type Check = "yes" | "no" | "unknown";
/** 1 (poor) – 5 (excellent); NaN = not assessed. */
export type Rating = number;

export interface Profile {
  businessName: string;
  category: Category;
  categoryOther: string;
  stage: Stage;
  country: string;
  city: string;
  locality: string;
  audiences: Audience[];
  price: PricePosition;
  /** Expected average order value the customer pays (₹). */
  aov: number;
  /** Total money available to open (₹). */
  budget: number;
  channels: Channel[];
  /** Times of day the concept plans to serve. */
  dayparts: Daypart[];
}

export interface ChannelRow {
  /** % of orders through this channel. */
  sharePct: number;
  /** Average order value on this channel, as the customer pays it (₹). */
  aov: number;
  /** Packaging per order (₹). */
  packaging: number;
  /** Merchant-funded discount, % of the order value. */
  discountPct: number;
}

export interface Finance {
  daysPerMonth: number;
  ordersPerDay: number;
  channels: Record<Channel, ChannelRow>;
  /** Menu prices include GST (true) or GST is added on top (false). */
  pricesIncludeGst: boolean;
  gstPct: number;
  /** Ingredient cost, % of net (ex-GST) menu value. */
  foodCostPct: number;
  /** Effective aggregator deduction on aggregator orders, % of the order value (commission + fees). */
  aggregatorPct: number;
  /** Card / UPI / gateway fees on non-aggregator orders, % of the order value (average across cash and digital). */
  paymentFeePct: number;
  /** Own rider or delivery partner cost per direct-delivery order (₹). */
  deliveryCostPerOrder: number;
  /** Variable labour per order (₹), e.g. per-order incentives. */
  laborPerOrder: number;
  otherPerOrder: number;
  fixed: {
    rent: number;
    maintenance: number;
    salaries: number;
    utilities: number;
    software: number;
    licences: number;
    marketing: number;
    other: number;
  };
  investment: {
    /** Security deposit — recoverable at the end of the lease. */
    deposit: number;
    equipment: number;
    interiors: number;
    inventory: number;
    launchMarketing: number;
    workingCapital: number;
    other: number;
  };
  /** Months to build up to the expected orders (used for the cash curve). */
  rampMonths: number;
  /** Monthly operating result the owner wants to reach (₹). */
  targetResult: number;
  scenarios: { conservative: ScenarioInput; optimistic: ScenarioInput };
}

export interface ScenarioInput {
  ordersPerDay: number;
  /** % change to every channel's order value. */
  aovChangePct: number;
  /** Percentage points added to food cost. */
  foodCostDelta: number;
  /** Percentage points added to the aggregator deduction. */
  aggregatorDelta: number;
  /** % change to rent. */
  rentChangePct: number;
}

export interface FormatInput {
  enabled: boolean;
  areaSqft: number;
  rent: number;
  maintenance: number;
  staff: number;
  salaries: number;
  utilities: number;
  otherFixed: number;
  seats: number;
  /** Equipment + interiors + deposit + other opening costs (₹). */
  setupInvestment: number;
  /** Orders the format can practically serve in a day. */
  capacityPerDay: number;
  /** The visitor's estimate of orders per day in this format. */
  expectedOrdersPerDay: number;
  /** % of orders by channel in this format. */
  mix: Record<Channel, number>;
  visibility: Rating;
}

export type CriterionId = "customer" | "financial" | "access" | "competition" | "delivery" | "infrastructure";

export type InfraItem = "commercialUse" | "power" | "ventilation" | "water" | "fireSafety" | "signage" | "licences";

export interface Site {
  id: string;
  name: string;
  address: string;
  city: string;
  propertyType: string;
  format: FormatId;
  areaSqft: number;
  rent: number;
  deposit: number;
  maintenance: number;
  fitOut: number;
  /** The visitor's estimate of orders per day here. */
  expectedOrdersPerDay: number;
  visibility: Rating;
  accessibility: Rating;
  parking: Rating;
  riderAccess: Rating;
  /** How strongly the visitor observed target customers here. */
  footfallRating: Rating;
  footfallNotes: string;
  segments: Audience[];
  competitors: number;
  differentiation: Rating;
  peakPeriods: Daypart[];
  limitations: string;
  infra: Record<InfraItem, Check>;
  evidence: Record<CriterionId, Evidence>;
  /** People from the target audience counted per hour, by daypart (field observation). */
  daypartCounts: Record<Daypart, number>;
  daypartSource: "field" | "comparable" | "example";
}

export type ExperimentType = "survey" | "footfall" | "competitor" | "popup" | "landing" | "ads" | "menu_trial";

export interface Experiment {
  id: string;
  type: ExperimentType;
  siteId: string;
  audience: string;
  hypothesis: string;
  budget: number;
  durationDays: number;
  metric: string;
  target: number;
  sampleSize: number;
  status: "planned" | "running" | "done";
  /** Results — entered by the visitor after running the test. */
  interest: number;
  enquiries: number;
  purchases: number;
  revenue: number;
  spend: number;
  feedback: string;
}

export interface Execution {
  kitchenTrial: Check;
  staffingPlan: Check;
  /** Minutes to prepare a typical order. */
  serviceMinutes: number;
  /** Orders the kitchen can make in its busiest hour. */
  peakCapacityPerHour: number;
  /** Share of the day's orders expected in the busiest hour (%). */
  peakSharePct: number;
  suppliers: Check;
  deliveryOps: Check;
  hoursDefined: Check;
  fundingConfirmed: Check;
}

export type Objective = "first_customers" | "repeat" | "delivery" | "weekday_lunch" | "evenings" | "awareness";

export interface Traction {
  siteId: string;
  budget: number;
  openingDate: string;
  objectives: Objective[];
  /** Orders a new customer is expected to place in their first 90 days (assumption). */
  ordersPerCustomer90: number;
}

export interface Analysis {
  version: 1;
  /** True while the fictional UrbanBite sample is loaded unchanged in spirit. */
  sample: boolean;
  profile: Profile;
  formats: Record<FormatId, FormatInput>;
  sites: Site[];
  weights: Record<CriterionId, number>;
  finance: Finance;
  execution: Execution;
  experiments: Experiment[];
  traction: Traction;
  /** The site and format the decision checks run on ("" = best-supported). */
  focusSiteId: string;
  focusFormat: FormatId | "";
  updatedAt: string;
}
