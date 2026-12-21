"use client";

import { CHANNELS, CHANNEL_ORDER } from "@/lib/qsr-compass/options";
import type { Channel } from "@/lib/qsr-compass/types";
import type { StepProps } from "./steps/ProfileStep";
import { NumField, inr } from "./ui";
import { cn } from "@/lib/utils";

/**
 * Per-order assumptions shared by FormatFit (step 2) and ProfitGate (step 4):
 * order value, packaging and discount by channel, plus ingredient and platform costs.
 */
export function UnitEconomics({ a, r, update, showShare }: Pick<StepProps, "a" | "r" | "update"> & { showShare?: boolean }) {
  const f = a.finance;
  const channels: Channel[] = a.profile.channels.length ? CHANNEL_ORDER.filter((c) => a.profile.channels.includes(c)) : CHANNEL_ORDER;
  const shareTotal = channels.reduce((s, c) => s + (Number.isFinite(f.channels[c].sharePct) ? f.channels[c].sharePct : 0), 0);
  const res = new Map(r.finance.channels.map((c) => [c.channel, c]));
  return (
    <div className="space-y-5">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-2 font-medium">Channel</th>
              {showShare && <th className="pb-2 font-medium">Share of orders</th>}
              <th className="pb-2 font-medium">Avg order value</th>
              <th className="pb-2 font-medium">Packaging / order</th>
              <th className="pb-2 font-medium">Merchant discount</th>
              {showShare && <th className="pb-2 text-right font-medium">Contribution / order</th>}
            </tr>
          </thead>
          <tbody>
            {channels.map((c) => {
              const row = f.channels[c];
              const cr = res.get(c);
              const set = (k: keyof typeof row) => (v: number) => update((d) => void (d.finance.channels[c][k] = v));
              return (
                <tr key={c} className="border-t border-line align-bottom">
                  <td className="py-2 pr-3 font-medium text-fg">{CHANNELS[c]}</td>
                  {showShare && (
                    <td className="py-2 pr-2">
                      <NumField label={`${CHANNELS[c]} share`} className="[&_label]:sr-only" suffix="%" max={100} value={row.sharePct} onChange={set("sharePct")} />
                    </td>
                  )}
                  <td className="py-2 pr-2">
                    <NumField label={`${CHANNELS[c]} order value`} className="[&_label]:sr-only" prefix="₹" value={row.aov} onChange={set("aov")} />
                  </td>
                  <td className="py-2 pr-2">
                    <NumField label={`${CHANNELS[c]} packaging`} className="[&_label]:sr-only" prefix="₹" value={row.packaging} onChange={set("packaging")} />
                  </td>
                  <td className="py-2 pr-2">
                    <NumField label={`${CHANNELS[c]} discount`} className="[&_label]:sr-only" suffix="%" max={100} value={row.discountPct} onChange={set("discountPct")} />
                  </td>
                  {showShare && (
                    <td className={cn("py-2 text-right tabular-nums", cr && cr.contribution < 0 ? "text-danger" : "text-fg")}>
                      {cr ? (
                        <>
                          {inr(cr.contribution)}
                          <span className="block text-xs text-muted">{cr.marginPct.toFixed(0)}% margin</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {showShare && shareTotal > 0 && Math.abs(shareTotal - 100) > 0.5 && <p className="mt-2 text-xs text-[#a86a00]">Shares add up to {Math.round(shareTotal)}% — they are scaled to 100% in the calculation.</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <NumField label="Ingredient cost" hint="% of net menu value" suffix="%" required value={f.foodCostPct} max={100} onChange={(v) => update((d) => void (d.finance.foodCostPct = v))} />
        {a.profile.channels.includes("aggregator") && (
          <NumField label="Aggregator deduction" hint="commission + fees, % of order" suffix="%" required value={f.aggregatorPct} max={100} onChange={(v) => update((d) => void (d.finance.aggregatorPct = v))} />
        )}
        <NumField label="Payment fees" hint="avg % on non-app orders" suffix="%" value={f.paymentFeePct} max={100} onChange={(v) => update((d) => void (d.finance.paymentFeePct = v))} />
        {a.profile.channels.includes("direct_delivery") && <NumField label="Own delivery cost" hint="per direct order" prefix="₹" value={f.deliveryCostPerOrder} onChange={(v) => update((d) => void (d.finance.deliveryCostPerOrder = v))} />}
        <NumField label="Variable labour" hint="per order, if any" prefix="₹" value={f.laborPerOrder} onChange={(v) => update((d) => void (d.finance.laborPerOrder = v))} />
        <NumField label="Other per-order costs" prefix="₹" value={f.otherPerOrder} onChange={(v) => update((d) => void (d.finance.otherPerOrder = v))} />
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <label className="inline-flex items-center gap-2 text-body">
          <input type="checkbox" className="size-4 accent-electric" checked={f.pricesIncludeGst} onChange={(e) => update((d) => void (d.finance.pricesIncludeGst = e.target.checked))} />
          Menu prices include GST
        </label>
        {f.pricesIncludeGst && <NumField label="GST rate" suffix="%" className="w-32" value={f.gstPct} max={40} onChange={(v) => update((d) => void (d.finance.gstPct = v))} />}
        <p className="text-xs text-muted">GST collected is passed to the government, so it is removed from revenue. Confirm your rate and input-credit position with your accountant.</p>
      </div>
    </div>
  );
}
