/**
 * UrbanBite Burgers — a FICTIONAL sample business. Every figure, site and
 * observation here is a hypothetical example to show how the tool works; none
 * are real properties, quotes, footfall counts or market data.
 */
import { emptyAnalysis, emptySite } from "./defaults";
import type { Analysis, Site } from "./types";

export const SAMPLE_NOTICE =
  "UrbanBite Burgers is a fictional example. Its sites, rents, costs, footfall and results are made-up figures to show how QSR Compass works — not real properties or market data.";

export function sampleAnalysis(): Analysis {
  const a = emptyAnalysis();
  a.sample = true;
  a.profile = {
    businessName: "UrbanBite Burgers",
    category: "burger",
    categoryOther: "",
    stage: "first",
    country: "India",
    city: "Thane, Maharashtra",
    locality: "Three fictional example areas",
    audiences: ["students", "office", "residential"],
    price: "mid",
    aov: 320,
    budget: 3200000,
    channels: ["dine_in", "takeaway", "aggregator"],
    dayparts: ["lunch", "afternoon", "evening", "late_night"],
  };

  const base = (over: Partial<Site>): Site => ({ ...emptySite(0), ...over });
  const siteA = base({
    id: "site-a",
    name: "Site A — office-district high street",
    address: "Fictional example: main road near office towers",
    city: "Thane",
    propertyType: "Street-facing shop",
    format: "high_street",
    areaSqft: 450,
    rent: 110000,
    deposit: 660000,
    maintenance: 12000,
    fitOut: 1600000,
    expectedOrdersPerDay: 130,
    visibility: 4,
    accessibility: 4,
    parking: 3,
    riderAccess: 4,
    footfallRating: 4,
    footfallNotes: "Example observation: busy lunch crowd from nearby offices; quieter after 9 pm.",
    segments: ["office", "students"],
    competitors: 5,
    differentiation: 3,
    peakPeriods: ["lunch", "evening"],
    limitations: "Example: landlord allows signage only above the shutter.",
    infra: { commercialUse: "yes", power: "yes", ventilation: "unknown", water: "yes", fireSafety: "yes", signage: "yes", licences: "unknown" },
    evidence: { customer: "estimated", financial: "verified", access: "estimated", competition: "estimated", delivery: "estimated", infrastructure: "estimated" },
    daypartCounts: { breakfast: 20, lunch: 95, afternoon: 40, evening: 75, late_night: 15 },
    daypartSource: "example",
  });
  const siteB = base({
    id: "site-b",
    name: "Site B — residential storefront",
    address: "Fictional example: ground-floor shop in a housing area",
    city: "Thane",
    propertyType: "Ground floor in a residential building",
    format: "high_street",
    areaSqft: 400,
    rent: 70000,
    deposit: 420000,
    maintenance: 6000,
    fitOut: 1400000,
    expectedOrdersPerDay: 95,
    visibility: 3,
    accessibility: 3,
    parking: 4,
    riderAccess: 5,
    footfallRating: 2,
    footfallNotes: "Example observation: few walk-ins by day; families out in the evening.",
    segments: ["residential", "families"],
    competitors: 2,
    differentiation: 4,
    peakPeriods: ["evening", "late_night"],
    limitations: "",
    infra: { commercialUse: "unknown", power: "yes", ventilation: "yes", water: "yes", fireSafety: "yes", signage: "unknown", licences: "unknown" },
    daypartCounts: { breakfast: 10, lunch: 35, afternoon: 30, evening: 85, late_night: 40 },
    daypartSource: "example",
  });
  const siteC = base({
    id: "site-c",
    name: "Site C — shopping mall kiosk",
    address: "Fictional example: food-court unit in a mall",
    city: "Thane",
    propertyType: "Mall unit / kiosk",
    format: "kiosk",
    areaSqft: 180,
    rent: 90000,
    deposit: 540000,
    maintenance: 45000,
    fitOut: 900000,
    expectedOrdersPerDay: 80,
    visibility: 5,
    accessibility: 4,
    parking: 4,
    riderAccess: 2,
    footfallRating: 4,
    footfallNotes: "Example observation: crowded weekends, thin weekday mornings.",
    segments: ["students", "families", "mixed"],
    competitors: 9,
    differentiation: 2,
    peakPeriods: ["afternoon", "evening"],
    limitations: "Example: the mall permits only electric cooking with no exhaust hood at this unit.",
    infra: { commercialUse: "yes", power: "yes", ventilation: "no", water: "yes", fireSafety: "yes", signage: "yes", licences: "unknown" },
    daypartCounts: { breakfast: 5, lunch: 60, afternoon: 75, evening: 90, late_night: 20 },
    daypartSource: "example",
  });
  a.sites = [siteA, siteB, siteC];

  const fmt = a.formats;
  Object.assign(fmt.high_street, { areaSqft: 450, rent: 110000, maintenance: 12000, staff: 7, salaries: 210000, utilities: 45000, otherFixed: 42000, seats: 8, setupInvestment: 2660000, capacityPerDay: 260, expectedOrdersPerDay: 130, mix: { dine_in: 15, takeaway: 45, direct_delivery: 0, aggregator: 40 }, visibility: 4 });
  Object.assign(fmt.dine_in, { areaSqft: 1200, rent: 210000, maintenance: 25000, staff: 12, salaries: 360000, utilities: 80000, otherFixed: 50000, seats: 40, setupInvestment: 5200000, capacityPerDay: 400, expectedOrdersPerDay: 170, mix: { dine_in: 55, takeaway: 15, direct_delivery: 0, aggregator: 30 }, visibility: 4 });
  Object.assign(fmt.kiosk, { areaSqft: 180, rent: 90000, maintenance: 45000, staff: 5, salaries: 150000, utilities: 25000, otherFixed: 30000, seats: 0, setupInvestment: 1440000, capacityPerDay: 220, expectedOrdersPerDay: 80, mix: { dine_in: 40, takeaway: 55, direct_delivery: 0, aggregator: 5 }, visibility: 5 });
  Object.assign(fmt.cloud_kitchen, { areaSqft: 300, rent: 45000, maintenance: 5000, staff: 5, salaries: 140000, utilities: 35000, otherFixed: 35000, seats: 0, setupInvestment: 1200000, capacityPerDay: 250, expectedOrdersPerDay: 90, mix: { dine_in: 0, takeaway: 0, direct_delivery: 10, aggregator: 90 }, visibility: 1 });
  Object.assign(fmt.counter, { areaSqft: 120, rent: 40000, maintenance: 4000, staff: 3, salaries: 80000, utilities: 15000, otherFixed: 15000, seats: 0, setupInvestment: 900000, capacityPerDay: 150, expectedOrdersPerDay: 70, mix: { dine_in: 0, takeaway: 85, direct_delivery: 0, aggregator: 15 }, visibility: 3 });

  a.finance = {
    ...a.finance,
    daysPerMonth: 30,
    ordersPerDay: 130,
    channels: {
      dine_in: { sharePct: 15, aov: 340, packaging: 5, discountPct: 0 },
      takeaway: { sharePct: 45, aov: 300, packaging: 18, discountPct: 0 },
      direct_delivery: { sharePct: 0, aov: 340, packaging: 22, discountPct: 0 },
      aggregator: { sharePct: 40, aov: 360, packaging: 22, discountPct: 8 },
    },
    pricesIncludeGst: true,
    gstPct: 5,
    foodCostPct: 32,
    aggregatorPct: 25,
    paymentFeePct: 1.2,
    deliveryCostPerOrder: 45,
    laborPerOrder: 0,
    otherPerOrder: 3,
    fixed: { rent: 110000, maintenance: 12000, salaries: 210000, utilities: 45000, software: 4000, licences: 3000, marketing: 25000, other: 10000 },
    investment: { deposit: 660000, equipment: 900000, interiors: 700000, inventory: 150000, launchMarketing: 150000, workingCapital: 200000, other: 100000 },
    rampMonths: 3,
    targetResult: 150000,
    scenarios: {
      conservative: { ordersPerDay: 91, aovChangePct: -5, foodCostDelta: 2, aggregatorDelta: 2, rentChangePct: 0 },
      optimistic: { ordersPerDay: 160, aovChangePct: 5, foodCostDelta: -1, aggregatorDelta: 0, rentChangePct: 0 },
    },
  };

  a.execution = {
    kitchenTrial: "unknown",
    staffingPlan: "yes",
    serviceMinutes: 6,
    peakCapacityPerHour: 30,
    peakSharePct: 18,
    suppliers: "unknown",
    deliveryOps: "yes",
    hoursDefined: "yes",
    fundingConfirmed: "yes",
  };

  a.experiments = [
    {
      id: "exp-survey",
      type: "survey",
      siteId: "site-a",
      audience: "Office workers and students within 1 km of Site A",
      hypothesis: "At least 40 of 100 target customers say they would buy a ₹300 burger meal at least once a week.",
      budget: 3000,
      durationDays: 7,
      metric: "Respondents who say they would buy at ₹300",
      target: 40,
      sampleSize: 100,
      status: "planned",
      interest: NaN,
      enquiries: NaN,
      purchases: NaN,
      revenue: NaN,
      spend: NaN,
      feedback: "",
    },
    {
      id: "exp-popup",
      type: "popup",
      siteId: "site-a",
      audience: "Office lunch crowd near Site A",
      hypothesis: "A 3-day lunch pop-up near Site A sells at least 50 meals at full price.",
      budget: 20000,
      durationDays: 3,
      metric: "Paid meals over 3 days",
      target: 50,
      sampleSize: NaN,
      status: "done",
      interest: 180,
      enquiries: 120,
      purchases: 64,
      revenue: 19840,
      spend: 18500,
      feedback: "Example: buyers liked the spicy burger; several asked whether we deliver.",
    },
    {
      id: "exp-ads",
      type: "ads",
      siteId: "site-b",
      audience: "Residents within 2 km of Site B",
      hypothesis: "₹5,000 of local ads brings at least 25 paid pre-orders for opening week.",
      budget: 5000,
      durationDays: 7,
      metric: "Paid pre-orders",
      target: 25,
      sampleSize: NaN,
      status: "planned",
      interest: NaN,
      enquiries: NaN,
      purchases: NaN,
      revenue: NaN,
      spend: NaN,
      feedback: "",
    },
  ];

  a.traction = { siteId: "site-a", budget: 60000, openingDate: "", objectives: ["first_customers", "weekday_lunch", "repeat"], ordersPerCustomer90: 3 };
  a.focusSiteId = "";
  a.focusFormat = "";
  a.updatedAt = new Date().toISOString();
  return a;
}
