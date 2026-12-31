/**
 * Money as whole paise (or cents): integers only, never decimals. Shared by the
 * server, the pages and the PDF. Totals come from ./gst.ts and are always
 * calculated on the server.
 */
export const CURRENCIES = {
  INR: { name: "Indian Rupee", words: "Rupees", minor: "Paise" },
  USD: { name: "US Dollar", words: "US Dollars", minor: "Cents" },
  EUR: { name: "Euro", words: "Euros", minor: "Cents" },
  GBP: { name: "British Pound", words: "Pounds Sterling", minor: "Pence" },
  AED: { name: "UAE Dirham", words: "UAE Dirhams", minor: "Fils" },
  AUD: { name: "Australian Dollar", words: "Australian Dollars", minor: "Cents" },
  CAD: { name: "Canadian Dollar", words: "Canadian Dollars", minor: "Cents" },
  SGD: { name: "Singapore Dollar", words: "Singapore Dollars", minor: "Cents" },
} as const; // all have two decimal places, which the rest of this file relies on
export type Currency = keyof typeof CURRENCIES;
export const isCurrency = (v: unknown): v is Currency => typeof v === "string" && Object.hasOwn(CURRENCIES, v);

/** The largest single amount accepted: 1,000 crore. Keeps every sum well inside exact integers. */
export const MAX_AMOUNT = 1_000_00_00_000_00;

/** Read a decimal typed by a person into an integer with `places` decimals. No floating point. */
function parseDecimal(text: string, places: number): number | null {
  const m = /^(\d{1,14})(?:\.(\d+))?$/.exec(text.trim().replace(/,/g, ""));
  if (!m || (m[2]?.length ?? 0) > places) return null;
  const n = Number(m[1] + (m[2] ?? "").padEnd(places, "0"));
  return Number.isSafeInteger(n) ? n : null;
}
export const parseMoney = (text: string) => {
  const n = parseDecimal(text, 2);
  return n !== null && n <= MAX_AMOUNT ? n : null;
};
/** Quantity in thousandths: "2.5" → 2500. */
export const parseQty = (text: string) => {
  const n = parseDecimal(text, 3);
  return n && n <= 1_000_000_000 ? n : null;
};
/** Percentage in hundredths: "18" → 1800. */
export const parsePercent = (text: string) => {
  const n = parseDecimal(text, 2);
  return n !== null && n <= 10_000 ? n : null;
};
/** Rupees per unit of currency, in millionths: "85.25" → 85250000. */
export const parseRate = (text: string) => {
  const n = parseDecimal(text, 6);
  return n && n <= 1_000_000_000 ? n : null;
};

/** a × b ÷ d, halves rounded up. Exact for any size. Inputs must not be negative. */
export function mulDiv(a: number, b: number, d: number) {
  const D = BigInt(d);
  const r = Number((BigInt(a) * BigInt(b) * 2n + D) / (D * 2n));
  if (!Number.isSafeInteger(r)) throw new Error("Amount is too large");
  return r;
}
export const toInr = (minor: number, rateMicro: number) => mulDiv(minor, rateMicro, 1_000_000);

const trimZeros = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);
export const formatQty = (milli: number) => trimZeros(`${Math.floor(milli / 1000)}.${String(milli % 1000).padStart(3, "0")}`);
export const formatPercent = (bps: number) => `${trimZeros(`${Math.floor(bps / 100)}.${String(bps % 100).padStart(2, "0")}`)}%`;
export const formatRate = (micro: number) => trimZeros(`${Math.floor(micro / 1e6)}.${String(micro % 1e6).padStart(6, "0")}`);
/** For editing in a form: 12500050 → "125000.50". */
export const plainAmount = (minor: number) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;

/** "1,25,000.00" for rupees, "125,000.00" for anything else. */
export function formatAmount(minor: number, currency: Currency = "INR") {
  const abs = Math.abs(minor);
  const whole = String(Math.floor(abs / 100));
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(currency === "INR" ? /\B(?=(\d{2})+$)/g : /\B(?=(\d{3})+$)/g, ",")},${last3}` : last3;
  return `${minor < 0 ? "-" : ""}${grouped}.${String(abs % 100).padStart(2, "0")}`;
}
export function formatMoney(minor: number, currency: Currency = "INR") {
  const body = formatAmount(Math.abs(minor), currency);
  return `${minor < 0 ? "-" : ""}${currency === "INR" ? `₹${body}` : `${currency} ${body}`}`;
}

const ONES = "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(" ");
const TENS = "_ _ Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(" ");
const INDIAN: [number, string][] = [[1e7, "Crore"], [1e5, "Lakh"], [1e3, "Thousand"], [100, "Hundred"]];
const WESTERN: [number, string][] = [[1e12, "Trillion"], [1e9, "Billion"], [1e6, "Million"], [1e3, "Thousand"], [100, "Hundred"]];
function words(n: number, scale: [number, string][]): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : "");
  const [size, name] = scale.find(([s]) => n >= s)!;
  const rest = n % size;
  return `${words(Math.floor(n / size), scale)} ${name}${rest ? ` ${words(rest, scale)}` : ""}`;
}
/** "Rupees One Lakh Twenty-Five Thousand and Paise Fifty Only". Lakh and crore for rupees. */
export function amountInWords(minor: number, currency: Currency = "INR") {
  const c = CURRENCIES[currency];
  const scale = currency === "INR" ? INDIAN : WESTERN;
  const part = minor % 100;
  return `${c.words} ${words(Math.floor(minor / 100), scale)}${part ? ` and ${c.minor} ${words(part, scale)}` : ""} Only`;
}
