/** Number formatting for the admin dashboard (Indian digit grouping). */
export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-IN");
export const fmtPct = (n: number) => `${(n * 100).toFixed(n > 0 && n < 0.1 ? 1 : 0)}%`;
export const fmtUsd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString("en-IN")}`);
export const fmtCompact = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}K` : fmtInt(n));

/** Date and time in India, e.g. "31 Dec 2026, 2:05 pm". */
export const fmtIst = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Chart colours — validated categorical slots (colour-blind safe as a set of 3) and chrome. */
export const VIZ = {
  series: ["#2a78d6", "#eb6834", "#1baf7a"],
  track: "#cde2fb",
  bar: "#2a78d6",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  good: "#006300",
  bad: "#d03b3b",
  warning: "#fab219",
} as const;
