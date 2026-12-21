/**
 * LARA AI Lab — LARA Solutions' free tools. One list for the "AI Lab" menu,
 * the footer and llms.txt. The AI Lab has its own window at /ai-lab (opened from the header's "AI Lab" button).
 */
export type FreeToolIcon = "container" | "sparkles" | "compass" | "store";

export interface FreeTool {
  slug: string;
  name: string;
  /** Short line for menus and cards. */
  tagline: string;
  description: string;
  /** Where the tool itself runs. */
  href: string;
  /** Optional public page describing it (when the tool lives elsewhere, e.g. LARA AI). */
  infoHref?: string;
  access: "100% Free" | "No sign-up" | "Free account";
  /** Opens in a new tab (the LARA AI app). */
  newTab?: boolean;
  icon: FreeToolIcon;
  category: string;
}

export const AI_LAB_PATH = "/ai-lab";
export const CONTAINER_IQ_PATH = "/ai-lab/container-iq";
export const QSR_COMPASS_PATH = "/ai-lab/qsr-compass";

export const freeTools: FreeTool[] = [
  {
    slug: "container-iq",
    name: "LARA ContainerIQ",
    tagline: "Container loading & freight optimization",
    description: "Calculate cargo volume, find the most cost-effective containers, visualize loading, and analyze weight distribution — all in one free tool.",
    href: CONTAINER_IQ_PATH,
    access: "Free account",
    icon: "container",
    category: "Logistics",
  },
  {
    slug: "qsr-compass",
    name: "LARA QSR Compass",
    tagline: "Restaurant location & feasibility planner",
    description: "Discover promising restaurant locations, compare outlet formats, calculate financial feasibility, and build a smarter customer acquisition plan.",
    href: QSR_COMPASS_PATH,
    access: "No sign-up",
    icon: "store",
    category: "Restaurant & QSR Intelligence",
  },
  {
    slug: "lara-ai",
    name: "AI writing tools",
    tagline: "AI captions, emails, bios, SEO copy & growth ideas",
    description: "Five free AI writing and growth tools for businesses, powered by Google Gemini, in the AI Lab with the same free account.",
    href: `${AI_LAB_PATH}#tools`,
    infoHref: AI_LAB_PATH,
    access: "Free account",
    icon: "sparkles",
    category: "AI writing & growth",
  },
  {
    slug: "opportunity-finder",
    name: "AI Opportunity Finder",
    tagline: "Discover where AI can help your business",
    description: "Answer six questions to see preliminary AI, automation, marketing and analytics opportunities for your business, with first steps.",
    href: "/opportunity-finder",
    access: "No sign-up",
    icon: "compass",
    category: "AI strategy",
  },
];
