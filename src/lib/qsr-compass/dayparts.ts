/**
 * DaypartDNA — when demand may come, from the visitor's own counts or
 * comparable sales. With no data it returns a field-research plan and labelled
 * hypotheses, never a forecast.
 */
import { isNum } from "./finance";
import { AUDIENCES, DAYPARTS, DAYPART_HOURS, DAYPART_ORDER } from "./options";
import type { Analysis, Audience, Category, Daypart, Site } from "./types";

export interface DaypartSiteResult {
  siteId: string;
  name: string;
  source: Site["daypartSource"];
  values: Record<Daypart, number | null>;
  /** 0–1 relative to the highest value across all sites (null = not observed). */
  intensity: Record<Daypart, number | null>;
  observed: Daypart[];
  missing: Daypart[];
  peaks: Daypart[];
  /** Dayparts at ≥ 30% of this site's peak. */
  activeHours: Daypart[];
  hypotheses: string[];
  staffing: string[];
  menu: string[];
  fieldPlan: string[];
}

/** Hypotheses by customer group — labelled as such in the UI, never used as data. */
const HYPOTHESIS: Partial<Record<Audience, string>> = {
  office: "Office areas often see stronger weekday lunch and early-evening traffic, and quieter weekends.",
  residential: "Residential areas often see evening and weekend demand, plus delivery at dinner time.",
  students: "College areas often see afternoon and evening demand, and quieter holidays.",
  commuters: "Commuter spots often peak at morning and evening rush hours.",
  families: "Family demand often concentrates on evenings and weekends.",
  delivery: "Delivery demand often peaks at dinner and late night.",
};

const DAYPART_START: Record<Daypart, string> = { breakfast: "7 am", lunch: "noon", afternoon: "3 pm", evening: "6 pm", late_night: "10 pm" };

const BREAKFAST_FRIENDLY: Category[] = ["tea_snacks", "bakery", "cafe", "sandwich", "indian_qsr", "healthy"];

export function analyzeDayparts(a: Analysis): DaypartSiteResult[] {
  const all = a.sites.flatMap((s) => DAYPART_ORDER.map((d) => s.daypartCounts[d]).filter((v) => isNum(v) && v >= 0));
  const max = all.length ? Math.max(...all, 0) : 0;
  return a.sites.map((s) => {
    const values = Object.fromEntries(DAYPART_ORDER.map((d) => [d, isNum(s.daypartCounts[d]) && s.daypartCounts[d] >= 0 ? s.daypartCounts[d] : null])) as Record<Daypart, number | null>;
    const intensity = Object.fromEntries(DAYPART_ORDER.map((d) => [d, values[d] === null ? null : max > 0 ? (values[d] as number) / max : 0])) as Record<Daypart, number | null>;
    const observed = DAYPART_ORDER.filter((d) => values[d] !== null);
    const missing = DAYPART_ORDER.filter((d) => values[d] === null);
    const siteMax = Math.max(0, ...observed.map((d) => values[d] as number));
    const peaks = siteMax > 0 ? observed.filter((d) => (values[d] as number) >= siteMax * 0.75) : [];
    const activeHours = siteMax > 0 ? observed.filter((d) => (values[d] as number) >= siteMax * 0.3) : [];

    const segs = s.segments.length ? s.segments : a.profile.audiences;
    const hypotheses = segs.map((x) => HYPOTHESIS[x]).filter((h): h is string => Boolean(h));

    const staffing: string[] = [];
    const menu: string[] = [];
    if (peaks.length) {
      staffing.push(`Schedule your fullest team for ${list(peaks)} and keep prep finished before ${DAYPART_START[peaks[0]!]}.`);
      const quiet = observed.filter((d) => !activeHours.includes(d));
      if (quiet.length) staffing.push(`${cap(list(quiet))} looked quiet — a smaller shift (or closing) may be enough, once confirmed by more counts.`);
      if (peaks.includes("breakfast") && !BREAKFAST_FRIENDLY.includes(a.profile.category)) menu.push("Breakfast traffic showed up: test a small breakfast or tea-time item before committing kitchen time to it.");
      if (peaks.includes("breakfast") && BREAKFAST_FRIENDLY.includes(a.profile.category)) menu.push("Breakfast traffic suits your menu — open early enough to catch it.");
      if (peaks.includes("lunch")) menu.push("Keep a fast lunch combo that can be served in a few minutes.");
      if (peaks.includes("afternoon")) menu.push("Snack-size items and drinks for the afternoon lull.");
      if (peaks.includes("evening") || peaks.includes("late_night")) menu.push("Share-size and family items for evenings; check that delivery coverage runs late enough.");
      if (!a.profile.dayparts.every((d) => activeHours.includes(d)))
        menu.push(`You plan to serve ${list(a.profile.dayparts)}; observed activity is strongest at ${list(activeHours)}.`);
    }

    const fieldPlan: string[] = [];
    if (missing.length) fieldPlan.push(`Count target customers for 30 minutes in each of: ${missing.map((d) => `${DAYPARTS[d].toLowerCase()} (${DAYPART_HOURS[d]})`).join(", ")}.`);
    if (observed.length) fieldPlan.push("Repeat every count on at least two weekdays and one weekend day; one visit is not enough to rely on.");
    else fieldPlan.push("Start with two weekdays and one weekend day, counting only people who match your target customers.");
    fieldPlan.push("Note queues and prices at the two nearest competitors during the same slots.");
    if (s.daypartSource === "example") fieldPlan.unshift("These numbers are fictional example data — replace them with your own counts.");

    return { siteId: s.id, name: s.name || "Untitled site", source: s.daypartSource, values, intensity, observed, missing, peaks, activeHours, hypotheses, staffing, menu, fieldPlan };
  });
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const list = (ds: Daypart[]) => {
  const names = ds.map((d) => DAYPARTS[d].toLowerCase());
  return names.length <= 1 ? (names[0] ?? "none") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

export const audienceList = (xs: Audience[]) => xs.map((x) => AUDIENCES[x].toLowerCase()).join(", ");
