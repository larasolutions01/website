import { DEFAULT_WEIGHTS } from "./sites";
import type { Analysis, Channel, Experiment, ExperimentType, Finance, FormatId, FormatInput, Site } from "./types";
import { newId } from "./demand";
import { EXPERIMENTS } from "./options";

/** A blank analysis: numbers the visitor hasn't entered stay NaN (shown as empty, never as 0). */

const N = NaN;
const mix = (dine_in: number, takeaway: number, direct_delivery: number, aggregator: number): Record<Channel, number> => ({ dine_in, takeaway, direct_delivery, aggregator });

export function emptyFormat(m: Record<Channel, number>): FormatInput {
  return { enabled: true, areaSqft: N, rent: N, maintenance: N, staff: N, salaries: N, utilities: N, otherFixed: N, seats: N, setupInvestment: N, capacityPerDay: N, expectedOrdersPerDay: N, mix: m, visibility: N };
}

/** Starting channel mixes per format — a structural starting point the visitor edits, not market data. */
export const DEFAULT_MIX: Record<FormatId, Record<Channel, number>> = {
  high_street: mix(10, 55, 0, 35),
  dine_in: mix(55, 15, 0, 30),
  kiosk: mix(45, 50, 0, 5),
  cloud_kitchen: mix(0, 0, 10, 90),
  counter: mix(0, 85, 0, 15),
};

export function emptySite(index: number): Site {
  return {
    id: newId("site"),
    name: `Site ${String.fromCharCode(65 + index)}`,
    address: "",
    city: "",
    propertyType: "",
    format: "high_street",
    areaSqft: N,
    rent: N,
    deposit: N,
    maintenance: N,
    fitOut: N,
    expectedOrdersPerDay: N,
    visibility: N,
    accessibility: N,
    parking: N,
    riderAccess: N,
    footfallRating: N,
    footfallNotes: "",
    segments: [],
    competitors: N,
    differentiation: N,
    peakPeriods: [],
    limitations: "",
    infra: { commercialUse: "unknown", power: "unknown", ventilation: "unknown", water: "unknown", fireSafety: "unknown", signage: "unknown", licences: "unknown" },
    evidence: { customer: "estimated", financial: "estimated", access: "estimated", competition: "estimated", delivery: "estimated", infrastructure: "estimated" },
    daypartCounts: { breakfast: N, lunch: N, afternoon: N, evening: N, late_night: N },
    daypartSource: "field",
  };
}

export function emptyExperiment(type: ExperimentType, siteId: string): Experiment {
  return {
    id: newId("exp"),
    type,
    siteId,
    audience: "",
    hypothesis: "",
    budget: N,
    durationDays: N,
    metric: EXPERIMENTS[type].metric,
    target: N,
    sampleSize: N,
    status: "planned",
    interest: N,
    enquiries: N,
    purchases: N,
    revenue: N,
    spend: N,
    feedback: "",
  };
}

const row = () => ({ sharePct: N, aov: N, packaging: N, discountPct: N });

export function emptyFinance(): Finance {
  return {
    daysPerMonth: 30,
    ordersPerDay: N,
    channels: { dine_in: row(), takeaway: row(), direct_delivery: row(), aggregator: row() },
    pricesIncludeGst: true,
    gstPct: 5,
    foodCostPct: N,
    aggregatorPct: N,
    paymentFeePct: N,
    deliveryCostPerOrder: N,
    laborPerOrder: N,
    otherPerOrder: N,
    fixed: { rent: N, maintenance: N, salaries: N, utilities: N, software: N, licences: N, marketing: N, other: N },
    investment: { deposit: N, equipment: N, interiors: N, inventory: N, launchMarketing: N, workingCapital: N, other: N },
    rampMonths: 3,
    targetResult: N,
    scenarios: {
      conservative: { ordersPerDay: N, aovChangePct: -5, foodCostDelta: 2, aggregatorDelta: 2, rentChangePct: 0 },
      optimistic: { ordersPerDay: N, aovChangePct: 5, foodCostDelta: -1, aggregatorDelta: 0, rentChangePct: 0 },
    },
  };
}

export function emptyAnalysis(): Analysis {
  const site = emptySite(0);
  return {
    version: 1,
    sample: false,
    profile: {
      businessName: "",
      category: "burger",
      categoryOther: "",
      stage: "first",
      country: "India",
      city: "",
      locality: "",
      audiences: [],
      price: "mid",
      aov: N,
      budget: N,
      channels: ["takeaway"],
      dayparts: ["lunch", "evening"],
    },
    formats: {
      high_street: emptyFormat(DEFAULT_MIX.high_street),
      dine_in: emptyFormat(DEFAULT_MIX.dine_in),
      kiosk: emptyFormat(DEFAULT_MIX.kiosk),
      cloud_kitchen: emptyFormat(DEFAULT_MIX.cloud_kitchen),
      counter: emptyFormat(DEFAULT_MIX.counter),
    },
    sites: [site],
    weights: { ...DEFAULT_WEIGHTS },
    finance: emptyFinance(),
    execution: {
      kitchenTrial: "unknown",
      staffingPlan: "unknown",
      serviceMinutes: N,
      peakCapacityPerHour: N,
      peakSharePct: N,
      suppliers: "unknown",
      deliveryOps: "unknown",
      hoursDefined: "unknown",
      fundingConfirmed: "unknown",
    },
    experiments: [],
    traction: { siteId: "", budget: N, openingDate: "", objectives: ["first_customers", "repeat"], ordersPerCustomer90: N },
    focusSiteId: "",
    focusFormat: "",
    updatedAt: new Date(0).toISOString(),
  };
}
