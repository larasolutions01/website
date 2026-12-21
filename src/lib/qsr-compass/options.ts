import type { Audience, Category, Channel, CriterionId, Daypart, ExperimentType, FormatId, InfraItem, Objective, PricePosition, Stage } from "./types";

/** Labels shared by the app, the report and the PDF. */

export const CATEGORIES: Record<Category, string> = {
  burger: "Burger outlet",
  pizza: "Pizza restaurant",
  sandwich: "Sandwich shop",
  tea_snacks: "Tea and snacks",
  cafe: "Café",
  fried_chicken: "Fried chicken",
  indian_qsr: "Indian quick-service food",
  bakery: "Bakery",
  healthy: "Healthy food outlet",
  other: "Other",
};

export const STAGES: Record<Stage, string> = {
  first: "First outlet",
  another: "Existing business opening another outlet",
  relocation: "Evaluating relocation",
  growth: "Existing outlet seeking better growth",
};

export const AUDIENCES: Record<Audience, string> = {
  students: "Students",
  office: "Office workers",
  families: "Families",
  residential: "Residential communities",
  commuters: "Commuters",
  delivery: "Delivery customers",
  mixed: "Mixed audiences",
};

export const PRICES: Record<PricePosition, string> = { budget: "Budget", mid: "Mid-range", premium: "Premium" };

export const CHANNELS: Record<Channel, string> = {
  dine_in: "Dine-in",
  takeaway: "Takeaway",
  direct_delivery: "Direct delivery",
  aggregator: "Delivery aggregators",
};
export const CHANNEL_ORDER: Channel[] = ["dine_in", "takeaway", "direct_delivery", "aggregator"];

export const DAYPARTS: Record<Daypart, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  afternoon: "Afternoon",
  evening: "Evening",
  late_night: "Late night",
};
export const DAYPART_ORDER: Daypart[] = ["breakfast", "lunch", "afternoon", "evening", "late_night"];
export const DAYPART_HOURS: Record<Daypart, string> = {
  breakfast: "7–11 am",
  lunch: "12–3 pm",
  afternoon: "3–6 pm",
  evening: "6–10 pm",
  late_night: "10 pm–1 am",
};

export const FORMATS: Record<FormatId, { name: string; short: string; summary: string; pros: string[]; cons: string[] }> = {
  high_street: {
    name: "High-street takeaway",
    short: "High-street",
    summary: "A street-facing shop built for walk-in takeaway orders, with a few stools at most.",
    pros: ["Visible to passers-by — the shopfront works as advertising", "Takeaway and delivery from one kitchen", "Lower fit-out than a full dine-in restaurant"],
    cons: ["Street-facing rent is usually higher per sq ft", "Depends on foot traffic past the door", "Little room for customers who want to sit"],
  },
  dine_in: {
    name: "Dine-in QSR",
    short: "Dine-in",
    summary: "A restaurant with seating, plus takeaway and delivery from the same kitchen.",
    pros: ["Suits families and groups who want to sit", "Higher order values are common with dine-in", "Builds a brand people can visit"],
    cons: ["Largest space, fit-out and staff costs", "Seats sit empty outside peak hours", "Longest payback if traffic is slow"],
  },
  kiosk: {
    name: "Mall food-court kiosk",
    short: "Mall kiosk",
    summary: "A counter in a mall food court with shared seating run by the mall.",
    pros: ["Mall footfall and shared seating", "Small kitchen and team", "Weekend and holiday crowds"],
    cons: ["Mall rules on hours, menu and fit-out", "Revenue-share or high CAM charges are common", "Weekday daytime traffic can be thin"],
  },
  cloud_kitchen: {
    name: "Cloud kitchen",
    short: "Cloud kitchen",
    summary: "A delivery-only kitchen with no customer-facing space.",
    pros: ["Lowest rent — a back-lane or upper-floor space works", "Small setup investment", "Can serve a wide delivery area"],
    cons: ["Almost every order pays aggregator commission", "No shopfront, so marketing must do all the work", "Ratings and app ranking drive demand"],
  },
  counter: {
    name: "Compact takeaway counter",
    short: "Counter",
    summary: "A very small counter or kiosk for fast, simple orders — tea, snacks, wraps.",
    pros: ["Smallest space, rent and team", "Fast service for commuters and office crowds", "Quick to set up and test a location"],
    cons: ["Limited menu and kitchen equipment", "Small capacity at peak times", "Weather and footfall dependent"],
  },
};
export const FORMAT_ORDER: FormatId[] = ["high_street", "dine_in", "kiosk", "cloud_kitchen", "counter"];

export const CRITERIA: Record<CriterionId, { name: string; short: string; help: string }> = {
  customer: {
    name: "Customer fit and demand evidence",
    short: "Customer fit",
    help: "How well the people around the site match your target customers, and how strongly you observed them there.",
  },
  financial: {
    name: "Rent and financial feasibility",
    short: "Rent & finance",
    help: "Rent and maintenance as a share of the sales you estimate here. Lower is safer; above roughly a quarter of sales is hard to sustain.",
  },
  access: { name: "Accessibility and visibility", short: "Access & visibility", help: "Your ratings for how visible the shop is, how easy it is to reach on foot or by road, and parking or pickup." },
  competition: {
    name: "Competition and differentiation",
    short: "Competition",
    help: "Nearby competitors you counted, balanced by how clearly your offer stands apart. A few competitors can signal demand; many with little difference is risky.",
  },
  delivery: { name: "Delivery suitability", short: "Delivery", help: "How easily delivery riders can reach, park and pick up. Not scored if you don't plan to deliver." },
  infrastructure: {
    name: "Infrastructure and regulatory feasibility",
    short: "Infrastructure",
    help: "Power, ventilation, water, fire safety, signage, permitted commercial use and licences — what you have checked for this premises.",
  },
};
export const CRITERION_ORDER: CriterionId[] = ["customer", "financial", "access", "competition", "delivery", "infrastructure"];

export const INFRA: Record<InfraItem, { label: string; critical: boolean }> = {
  commercialUse: { label: "Food business use is permitted for this premises (zoning, society or landlord NOC)", critical: true },
  ventilation: { label: "Kitchen exhaust, ventilation and gas or cooking fuel are possible", critical: true },
  power: { label: "Enough electrical load for the kitchen equipment", critical: false },
  water: { label: "Water supply and drainage for a food kitchen", critical: false },
  fireSafety: { label: "Fire safety requirements can be met", critical: true },
  signage: { label: "Signage is allowed where customers will see it", critical: false },
  licences: { label: "Licence needs checked (e.g. FSSAI, trade or shop licence, fire NOC)", critical: false },
};
export const INFRA_ORDER: InfraItem[] = ["commercialUse", "ventilation", "fireSafety", "power", "water", "signage", "licences"];

export const EXPERIMENTS: Record<ExperimentType, { name: string; what: string; metric: string; interestLabel: string }> = {
  survey: {
    name: "Local customer survey",
    what: "Ask people near the site what they buy, when, and at what price.",
    metric: "Share of target customers who say they would buy at your price",
    interestLabel: "Said they would buy",
  },
  footfall: {
    name: "On-site footfall count",
    what: "Count target customers passing the site in each daypart, on weekdays and weekends.",
    metric: "Target customers per hour at peak",
    interestLabel: "People counted",
  },
  competitor: {
    name: "Competitor and neighbourhood check",
    what: "Visit nearby outlets at peak times: queues, prices, menu, delivery ratings.",
    metric: "Competitors visited with notes",
    interestLabel: "Outlets visited",
  },
  popup: {
    name: "Small food pop-up (with permission)",
    what: "Sell your menu for a few days at a permitted spot near the site.",
    metric: "Paid orders per day",
    interestLabel: "People who stopped or asked",
  },
  landing: {
    name: "Hyperlocal landing page",
    what: "A simple page with your menu and an opening offer; collect pre-orders or sign-ups for the area.",
    metric: "Pre-orders or paid vouchers",
    interestLabel: "Visits or sign-ups",
  },
  ads: {
    name: "Small local ad test",
    what: "A limited-budget ad aimed at the site's area, sending people to a pre-order or offer.",
    metric: "Paid pre-orders per ₹1,000 spent",
    interestLabel: "Clicks or views",
  },
  menu_trial: {
    name: "Test offer or menu trial",
    what: "Try a hero item or price point with real buyers (pop-up, office tasting, society stall).",
    metric: "Repeat buyers within 2 weeks",
    interestLabel: "Tasted or asked",
  },
};
export const EXPERIMENT_ORDER: ExperimentType[] = ["survey", "footfall", "competitor", "popup", "landing", "ads", "menu_trial"];

export const OBJECTIVES: Record<Objective, string> = {
  awareness: "Get known in the neighbourhood",
  first_customers: "Win first customers quickly",
  repeat: "Build repeat customers",
  delivery: "Grow delivery orders",
  weekday_lunch: "Fill weekday lunch",
  evenings: "Fill evenings and weekends",
};

export const PROPERTY_TYPES = ["Street-facing shop", "Mall unit / kiosk", "Ground floor in a residential building", "Commercial complex", "Back-lane / upper-floor kitchen", "Other"];
