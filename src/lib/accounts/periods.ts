/** Financial years (April to March), quarters and months. Dates are YYYY-MM-DD, in India time. */
import { todayIst } from "./types";

/** The financial year a date falls in, by its first year: 2026 means April 2026 to March 2027. */
export const fyOf = (date: string) => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
export const fyLabel = (fy: number) => `${fy}–${String((fy + 1) % 100).padStart(2, "0")}`;
/** A credit note issued after this can't be put in a GST return (section 34(2) of the CGST Act). */
export const creditDeadline = (invoiceDate: string) => `${fyOf(invoiceDate) + 1}-11-30`;

export const MONTH_NAMES = "January February March April May June July August September October November December".split(" ");
/** Months in financial year order. */
const ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
const name = (m: number) => MONTH_NAMES[m - 1]!;
const quarter = (q: number) => [ORDER[q * 3 - 3]!, ORDER[q * 3 - 1]!] as const;

/** The parts of a year a person can choose. */
export const PARTS: { value: string; label: string }[] = [
  { value: "all", label: "Whole year" },
  ...[1, 2, 3, 4].map((q) => ({ value: `q${q}`, label: `${name(quarter(q)[0])} to ${name(quarter(q)[1])}` })),
  ...ORDER.map((m) => ({ value: `m${m}`, label: name(m) })),
];

export interface Period {
  fy: number;
  part: string;
  from: string;
  to: string;
  label: string;
}
const FIRST_FY = 2020;

export function readPeriod(sp: Record<string, string | undefined>, today = todayIst()): Period {
  const now = fyOf(today);
  const typed = /^\d{4}$/.test(sp.fy ?? "") ? Number(sp.fy) : now;
  const fy = typed >= FIRST_FY && typed <= now ? typed : now;
  const part = PARTS.some((p) => p.value === sp.part) ? sp.part! : "all";
  const n = Number(part.slice(1));
  const [first, last] = part === "all" ? ([4, 3] as const) : part[0] === "q" ? quarter(n) : ([n, n] as const);
  const year = (m: number) => (m < 4 ? fy + 1 : fy);
  const mm = (m: number) => String(m).padStart(2, "0");
  const days = new Date(Date.UTC(year(last), last, 0)).getUTCDate();
  const label = part === "all" ? `Financial year ${fyLabel(fy)}` : first === last ? `${name(first)} ${year(first)}` : `${name(first)} to ${name(last)} ${year(last)}`;
  return { fy, part, from: `${year(first)}-${mm(first)}-01`, to: `${year(last)}-${mm(last)}-${days}`, label };
}
/** The years to choose from, newest first. */
export const fyChoices = (today = todayIst()) => Array.from({ length: Math.min(6, fyOf(today) - FIRST_FY + 1) }, (_, i) => fyOf(today) - i);
export const periodQuery = (p: Pick<Period, "fy" | "part">) => `fy=${p.fy}&part=${p.part}`;
/** For a statement: the same, but ending today if the period isn't over yet. */
export function statementPeriod(sp: Record<string, string | undefined>, today = todayIst()): Period {
  const p = readPeriod(sp, today);
  return p.from <= today && p.to > today ? { ...p, to: today } : p;
}
