"use client";

import { ColumnChart } from "@/components/admin/ColumnChart";
import { VIZ } from "@/components/admin/format";
import { formatMoney } from "@/lib/accounts/money";

/** ₹1.5L, ₹2Cr: short enough for an axis. */
const short = (rupees: number) => {
  const [n, unit] = rupees >= 1e7 ? [rupees / 1e7, "Cr"] : rupees >= 1e5 ? [rupees / 1e5, "L"] : rupees >= 1000 ? [rupees / 1000, "K"] : [rupees, ""];
  return `₹${Number(n.toFixed(1))}${unit}`;
};

/** Money in and out by month. Amounts arrive in paise. */
export function MoneyChart({ months }: { months: { label: string; in: number; out: number; href: string }[] }) {
  return (
    <ColumnChart
      grouped
      label="Money in and out by month"
      series={[{ name: "Money in", color: VIZ.series[0] }, { name: "Money out", color: VIZ.series[1] }]}
      buckets={months.map((m) => ({ label: m.label, values: [m.in / 100, m.out / 100], href: m.href }))}
      format={(rupees) => formatMoney(Math.round(rupees * 100))}
      axisFormat={short}
      axisWidth={52}
    />
  );
}
