/**
 * Saving, restoring, exporting and importing an analysis. Everything stays in
 * the visitor's browser; nothing is sent anywhere. Imported files are merged
 * onto a blank analysis key by key, so unknown or malformed fields are dropped.
 */
import { emptyAnalysis, emptyExperiment, emptySite } from "./defaults";
import { AUDIENCES, CATEGORIES, CHANNELS, DAYPARTS, EXPERIMENTS, FORMATS, OBJECTIVES, PRICES, STAGES } from "./options";
import type { Analysis } from "./types";

export const STORAGE_KEY = "lara-qsr-compass:v1";
const MAX_TEXT = 2000;

type Json = unknown;

/** Merge `raw` onto `template`, keeping the template's shape and types. */
function merge<T>(template: T, raw: Json): T {
  if (typeof template === "number") {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw as T;
    return (raw === null || raw === undefined ? NaN : typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : template) as T;
  }
  if (typeof template === "string") return (typeof raw === "string" ? raw.slice(0, MAX_TEXT) : template) as T;
  if (typeof template === "boolean") return (typeof raw === "boolean" ? raw : template) as T;
  if (Array.isArray(template)) return (Array.isArray(raw) ? raw.filter((x) => typeof x === "string").slice(0, 20) : template) as T;
  if (template && typeof template === "object") {
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, Json>) : {};
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(template as object)) out[k] = merge((template as Record<string, unknown>)[k], src[k]);
    return out as T;
  }
  return template;
}

const oneOf = <K extends string>(v: string, allowed: Record<K, unknown>, fallback: NoInfer<K>): K => (v in allowed ? (v as K) : fallback);
const someOf = <K extends string>(vs: string[], allowed: Record<K, unknown>): K[] => [...new Set(vs.filter((v): v is K => v in allowed))];

export function normalizeAnalysis(raw: Json): Analysis {
  const base = emptyAnalysis();
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, Json>;
  const a = merge(base, src);
  const rawSites = Array.isArray(src.sites) ? src.sites.slice(0, 3) : [];
  a.sites = rawSites.length ? rawSites.map((s, i) => merge({ ...emptySite(i), id: "" }, s)) : base.sites;
  a.sites.forEach((s, i) => {
    if (!s.id) s.id = `site-${i + 1}`;
    s.format = oneOf(s.format, FORMATS, "high_street");
    s.segments = someOf(s.segments, AUDIENCES);
    s.peakPeriods = someOf(s.peakPeriods, DAYPARTS);
    s.daypartSource = oneOf(s.daypartSource, { field: 1, comparable: 1, example: 1 }, "field");
    for (const k of Object.keys(s.infra) as (keyof typeof s.infra)[]) s.infra[k] = oneOf(s.infra[k], { yes: 1, no: 1, unknown: 1 }, "unknown");
    for (const k of Object.keys(s.evidence) as (keyof typeof s.evidence)[]) s.evidence[k] = oneOf(s.evidence[k], { verified: 1, estimated: 1 }, "estimated");
  });
  const rawExp = Array.isArray(src.experiments) ? src.experiments.slice(0, 12) : [];
  a.experiments = rawExp.map((e, i) => {
    const type = oneOf((e as { type?: string })?.type ?? "", EXPERIMENTS, "survey");
    const x = merge({ ...emptyExperiment(type, ""), id: "" }, e);
    x.type = type;
    if (!x.id) x.id = `exp-${i + 1}`;
    x.status = oneOf(x.status, { planned: 1, running: 1, done: 1 }, "planned");
    return x;
  });
  const p = a.profile;
  p.category = oneOf(p.category, CATEGORIES, "other");
  p.stage = oneOf(p.stage, STAGES, "first");
  p.price = oneOf(p.price, PRICES, "mid");
  p.audiences = someOf(p.audiences, AUDIENCES);
  p.channels = someOf(p.channels, CHANNELS);
  p.dayparts = someOf(p.dayparts, DAYPARTS);
  a.traction.objectives = someOf(a.traction.objectives, OBJECTIVES);
  for (const k of ["kitchenTrial", "staffingPlan", "suppliers", "deliveryOps", "hoursDefined", "fundingConfirmed"] as const) a.execution[k] = oneOf(a.execution[k], { yes: 1, no: 1, unknown: 1 }, "unknown");
  a.focusFormat = a.focusFormat ? oneOf(a.focusFormat, FORMATS, "high_street") : "";
  if (a.focusSiteId && !a.sites.some((s) => s.id === a.focusSiteId)) a.focusSiteId = "";
  a.version = 1;
  return a;
}

/** JSON for export/storage (NaN becomes null). */
export const serialize = (a: Analysis) => JSON.stringify(a, null, 2);

export function parseAnalysisJson(text: string): { ok: true; analysis: Analysis } | { ok: false; error: string } {
  try {
    const raw = JSON.parse(text) as Json;
    if (!raw || typeof raw !== "object" || (raw as { version?: unknown }).version !== 1 || !(raw as { profile?: unknown }).profile)
      return { ok: false, error: "This file isn't a QSR Compass analysis." };
    return { ok: true, analysis: normalizeAnalysis(raw) };
  } catch {
    return { ok: false, error: "The file couldn't be read as JSON." };
  }
}

export function loadSaved(): Analysis | null {
  try {
    const text = window.localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    const r = parseAnalysisJson(text);
    return r.ok ? r.analysis : null;
  } catch {
    return null;
  }
}

export function save(a: Analysis) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(a));
    return true;
  } catch {
    return false;
  }
}

export function clearSaved() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}
