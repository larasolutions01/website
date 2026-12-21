import { z } from "zod";

/**
 * First-touch attribution: how a visitor arrived (browser-safe; shared by the
 * forms, LARA AI sign-ups, the lead API and the admin insights).
 *
 * Kept in sessionStorage for the visit only (see lib/analytics.ts) and sent
 * with enquiries / sign-ups, so the admin dashboard can show which channels,
 * campaigns, keywords and Google ads bring leads.
 */
export interface Attribution {
  landingPage?: string;
  referrer?: string;
  aiSource?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  /** Google Ads click IDs (auto-tagging): web, iOS app-to-web, and web-to-app variants. */
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
}

const s = (max: number) => z.string().trim().max(max).optional();

/** What the server accepts (unknown keys are dropped). */
export const attributionSchema = z
  .object({
    landingPage: s(300),
    referrer: s(300),
    aiSource: s(60),
    utmSource: s(100),
    utmMedium: s(100),
    utmCampaign: s(100),
    utmTerm: s(100),
    utmContent: s(100),
    gclid: s(200),
    gbraid: s(200),
    wbraid: s(200),
  })
  .strip();

/** Validated attribution, or undefined when absent / empty / malformed. */
export function cleanAttribution(input: unknown): Attribution | undefined {
  const r = attributionSchema.safeParse(input);
  if (!r.success) return undefined;
  const entries = Object.entries(r.data).filter(([, v]) => typeof v === "string" && v !== "");
  return entries.length ? (Object.fromEntries(entries) as Attribution) : undefined;
}

export type Channel = "Google Ads" | "Paid (other)" | "AI assistants" | "Organic search" | "Social" | "Email" | "Referral" | "Campaign (other)" | "Direct" | "Unknown";

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|ecosia|baidu|brave)\./i;
const SOCIAL = /(^|\.)(facebook|fb|instagram|linkedin|lnkd|t|twitter|x|youtube|youtu|whatsapp|wa|pinterest|reddit|threads|quora)\.(com|me|co|in|be|net)$/i;
const PAID_MEDIUM = /^(cpc|ppc|paid|paidsearch|paid-search|paid_social|paidsocial|paid-social|display|cpm|banner|retargeting)$/i;

const hostOf = (url?: string) => {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

/** Marketing channel for a lead, from its first-touch attribution. */
export function classifyChannel(a: Attribution | undefined | null): Channel {
  if (!a) return "Unknown";
  const source = (a.utmSource ?? "").toLowerCase();
  const medium = (a.utmMedium ?? "").toLowerCase();
  if (a.gclid || a.gbraid || a.wbraid || (/^(google|adwords|googleads)$/.test(source) && PAID_MEDIUM.test(medium))) return "Google Ads";
  if (PAID_MEDIUM.test(medium)) return "Paid (other)";
  if (a.aiSource) return "AI assistants";
  if (medium === "email" || /newsletter|mailchimp|email/.test(source)) return "Email";
  if (medium === "social" || medium === "social-organic") return "Social";
  const host = hostOf(a.referrer);
  if (host && SEARCH.test(host)) return "Organic search";
  if (host && SOCIAL.test(host)) return "Social";
  if (host) return "Referral";
  if (source) return "Campaign (other)";
  return "Direct";
}

/** Referring site, for reporting ("google.com", "linkedin.com"…). */
export const referrerHost = (a: Attribution | undefined | null) => hostOf(a?.referrer) || undefined;
