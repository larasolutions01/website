import type { Attribution } from "./attribution";
/**
 * Consent-aware analytics events (GA4 / GTM).
 *
 * Events are only sent when an analytics tag is present — which only happens
 * after the visitor accepts analytics in the consent banner. Without consent
 * these calls are no-ops.
 */

/** The admin area is never measured. */
export const analyticsAllowed = (pathname: string | null) => !/^\/admin(\/|$)/.test(pathname ?? "");

type Params = Record<string, string | number | boolean | undefined>;

export function track(event: string, params: Params = {}) {
  if (typeof window === "undefined") return;
  const w = window as Window & { gtag?: (...args: unknown[]) => void; dataLayer?: unknown[] };
  if (typeof w.gtag === "function") w.gtag("event", event, params);
  else if (Array.isArray(w.dataLayer)) w.dataLayer.push({ event, ...params });
}

/** Known AI assistant / AI search referrer hosts → readable source name. */
export const AI_REFERRERS: { pattern: RegExp; source: string }[] = [
  { pattern: /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/, source: "ChatGPT" },
  { pattern: /(^|\.)perplexity\.ai$/, source: "Perplexity" },
  { pattern: /(^|\.)copilot\.microsoft\.com$/, source: "Microsoft Copilot" },
  { pattern: /(^|\.)gemini\.google\.com$/, source: "Gemini" },
  { pattern: /(^|\.)claude\.ai$/, source: "Claude" },
  { pattern: /(^|\.)you\.com$/, source: "You.com" },
  { pattern: /(^|\.)phind\.com$/, source: "Phind" },
];

export function classifyAiReferrer(referrer: string): string | undefined {
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    return AI_REFERRERS.find((r) => r.pattern.test(host))?.source;
  } catch {
    return undefined;
  }
}

export type { Attribution } from "./attribution";

const KEY = "lara-attribution";

/** First-touch attribution for this browser session (sessionStorage only). */
export function readAttribution(): Attribution | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Attribution) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * First-touch attribution from a landing URL (pure, for tests). Includes UTM
 * tags, the Google Ads click IDs (gclid / gbraid / wbraid) and AI referrers.
 */
export function parseAttribution({ search, referrer: rawReferrer, origin, pathname }: { search: string; referrer: string; origin: string; pathname: string }): Attribution {
  const params = new URLSearchParams(search);
  const get = (k: string, max: number) => params.get(k)?.trim().slice(0, max) || undefined;
  const referrer = rawReferrer && !rawReferrer.startsWith(origin) ? rawReferrer.slice(0, 300) : undefined;
  const utmSource = get("utm_source", 100);
  const aiSource = (referrer && classifyAiReferrer(referrer)) || (utmSource && /chatgpt|openai|perplexity|copilot|gemini|claude/i.test(utmSource) ? utmSource : undefined);
  const a: Attribution = {
    landingPage: pathname.slice(0, 300),
    referrer,
    aiSource,
    utmSource,
    utmMedium: get("utm_medium", 100),
    utmCampaign: get("utm_campaign", 100),
    utmTerm: get("utm_term", 100),
    utmContent: get("utm_content", 100),
    gclid: get("gclid", 200),
    gbraid: get("gbraid", 200),
    wbraid: get("wbraid", 200),
  };
  return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) as Attribution;
}

export function captureAttribution(): Attribution | undefined {
  if (typeof window === "undefined") return undefined;
  const existing = readAttribution();
  if (existing) return existing;
  const a = parseAttribution({ search: window.location.search, referrer: document.referrer, origin: window.location.origin, pathname: window.location.pathname });
  try {
    sessionStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* storage unavailable */
  }
  return a;
}
