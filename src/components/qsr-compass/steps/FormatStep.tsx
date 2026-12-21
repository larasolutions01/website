"use client";

import { useState } from "react";
import { ChevronDown, Trophy } from "lucide-react";
import { CHANNELS, CHANNEL_ORDER, FORMATS, FORMAT_ORDER } from "@/lib/qsr-compass/options";
import { FIT_STATUS_LABEL, type FitStatus, type FormatResult } from "@/lib/qsr-compass/formats";
import type { FormatId } from "@/lib/qsr-compass/types";
import { cn } from "@/lib/utils";
import type { StepProps } from "./ProfileStep";
import { Badge, Callout, Card, NumField, RatingField, StepHeader, inr, lakh, signedInr, SERIES, type Tone } from "../ui";
import { BulletRows, ColumnChart } from "../charts";
import { UnitEconomics } from "../UnitEconomics";

export const fitTone = (s: FitStatus): Tone => (s === "suitable" ? "good" : s === "validate" ? "warn" : "bad");
export const beText = (r: { breakEven: FormatResult["breakEven"] }) => (r.breakEven.kind === "orders" ? `${Math.ceil(r.breakEven.perDay)}` : r.breakEven.kind === "zero" ? "0" : "Not reachable");

function FormatEditor({ id, a, update }: { id: FormatId } & Pick<StepProps, "a" | "update">) {
  const f = a.formats[id];
  const set = (k: keyof typeof f) => (v: number) => update((d) => void ((d.formats[id] as unknown as Record<string, number>)[k] = v));
  const channels = a.profile.channels.length ? CHANNEL_ORDER.filter((c) => a.profile.channels.includes(c)) : CHANNEL_ORDER;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <NumField label="Area" suffix="sq ft" value={f.areaSqft} onChange={set("areaSqft")} />
        <NumField label="Monthly rent" prefix="₹" required value={f.rent} onChange={set("rent")} />
        <NumField label="Maintenance / CAM" prefix="₹" value={f.maintenance} onChange={set("maintenance")} />
        <NumField label="Staff" hint="people" value={f.staff} onChange={set("staff")} />
        <NumField label="Salaries / month" prefix="₹" required value={f.salaries} onChange={set("salaries")} />
        <NumField label="Utilities / month" prefix="₹" value={f.utilities} onChange={set("utilities")} />
        <NumField label="Other fixed / month" hint="software, licences, marketing" prefix="₹" value={f.otherFixed} onChange={set("otherFixed")} />
        <NumField label="Seats" value={f.seats} onChange={set("seats")} />
        <NumField label="Setup investment" hint="equipment, fit-out, deposit" prefix="₹" required value={f.setupInvestment} onChange={set("setupInvestment")} />
        <NumField label="Daily capacity" hint="orders it can serve" required value={f.capacityPerDay} onChange={set("capacityPerDay")} />
        <NumField label="Your expected orders" hint="per day" required value={f.expectedOrdersPerDay} onChange={set("expectedOrdersPerDay")} />
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-body">Channel mix in this format (% of orders)</p>
        <div className="grid gap-3 sm:grid-cols-4">
          {channels.map((c) => (
            <NumField key={c} label={CHANNELS[c]} suffix="%" max={100} value={f.mix[c]} onChange={(v) => update((d) => void (d.formats[id].mix[c] = v))} />
          ))}
        </div>
      </div>
      <RatingField label="Customer-facing visibility" value={f.visibility} onChange={set("visibility")} />
    </div>
  );
}

export function FormatStep({ a, r, update }: StepProps) {
  const [open, setOpen] = useState<FormatId | null>(null);
  const results = r.formats;
  const byId = new Map(results.map((x) => [x.id, x]));
  const chartRows = results.filter((x) => x.complete);
  return (
    <div>
      <StepHeader
        n={2}
        title="Compare outlet formats"
        intro="A full restaurant isn't the only option. Enter your own cost estimates for each format; FormatFit compares fixed costs, break-even and capacity, then explains which formats fit your customers and budget — not just which is cheapest."
      />
      {a.sample && <Callout tone="warn" className="mb-5">All format costs below are fictional example estimates for the UrbanBite sample — not market rates. Replace them with real quotes.</Callout>}

      <Card title="Per-order assumptions" subtitle="Shared with step 4. Contribution per order = net order value − ingredients, packaging, platform deductions, fees and discounts." className="mb-5">
        <UnitEconomics a={a} r={r} update={update} />
      </Card>

      <Card title="Format assumptions" subtitle="Open a format to edit its costs. Untick formats you don't want compared." className="mb-5">
        <ul className="divide-y divide-line rounded-xl border border-line">
          {FORMAT_ORDER.map((id) => {
            const f = a.formats[id];
            const res = byId.get(id);
            const isOpen = open === id;
            return (
              <li key={id}>
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <input type="checkbox" aria-label={`Compare ${FORMATS[id].name}`} className="size-4 accent-electric" checked={f.enabled} onChange={(e) => update((d) => void (d.formats[id].enabled = e.target.checked))} />
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)} className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left">
                    <span className="min-w-0">
                      <span className="block font-semibold text-fg">{FORMATS[id].name}</span>
                      <span className="block truncate text-xs text-muted">{FORMATS[id].summary}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {res && f.enabled && <Badge tone={fitTone(res.status)}>{FIT_STATUS_LABEL[res.status]}</Badge>}
                      <ChevronDown aria-hidden className={cn("size-4 text-muted transition-transform", isOpen && "rotate-180")} />
                    </span>
                  </button>
                </div>
                {isOpen && (
                  <div className="border-t border-line bg-section-tint/40 px-4 py-4">
                    <FormatEditor id={id} a={a} update={update} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {results.length > 0 && (
        <>
          <Card title="Side-by-side comparison" className="mb-5">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-medium">Format</th>
                    <th className="py-2 pr-3 text-right font-medium">Fixed costs / month</th>
                    <th className="py-2 pr-3 text-right font-medium">Setup investment</th>
                    <th className="py-2 pr-3 text-right font-medium">Contribution / order</th>
                    <th className="py-2 pr-3 text-right font-medium">Break-even / day</th>
                    <th className="py-2 pr-3 text-right font-medium">Capacity / day</th>
                    <th className="py-2 pr-3 text-right font-medium">Monthly result</th>
                    <th className="py-2 text-right font-medium">Payback</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((x, i) => (
                    <tr key={x.id} className="border-b border-line last:border-0">
                      <td className="py-2.5 pr-3">
                        <span className="flex items-center gap-1.5 font-medium text-fg">
                          {i === 0 && x.status !== "not_feasible" && <Trophy aria-label="Best supported" className="size-3.5 text-sunrise" />}
                          {x.name}
                        </span>
                        {!x.complete && <span className="text-xs text-[#a86a00]">Incomplete</span>}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{inr(x.fixedMonthly)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{lakh(x.setupInvestment)}</td>
                      <td className={cn("py-2.5 pr-3 text-right tabular-nums", x.contributionPerOrder <= 0 && "text-danger")}>{inr(x.contributionPerOrder)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{beText(x)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{x.capacityPerDay ? Math.round(x.capacityPerDay) : "—"}</td>
                      <td className={cn("py-2.5 pr-3 text-right tabular-nums", x.monthlyResult < 0 ? "text-danger" : "text-fg")}>{signedInr(x.monthlyResult)}</td>
                      <td className="whitespace-nowrap py-2.5 text-right tabular-nums">{x.paybackMonths === null ? "Never" : `${x.paybackMonths.toFixed(1)} mo`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted">Monthly result = contribution × expected orders − fixed costs, before tax, interest and depreciation. Payback is setup investment ÷ monthly result at full volume, under your assumptions.</p>
          </Card>

          {chartRows.length > 0 && (
            <div className="mb-5 grid gap-5 lg:grid-cols-2">
              <Card title="Break-even vs capacity" subtitle="How much of each format's daily capacity break-even uses.">
                <BulletRows
                  rows={chartRows.map((x) => ({
                    label: x.name,
                    capacity: x.capacityPerDay,
                    expected: x.expectedOrdersPerDay,
                    breakEven: x.breakEven.kind === "orders" ? x.breakEven.perDay : x.breakEven.kind === "zero" ? 0 : null,
                    note: x.breakEvenLoadPct === null ? "BE not reachable" : `BE at ${Math.round(x.breakEvenLoadPct)}% of capacity`,
                  }))}
                />
              </Card>
              <Card title="Monthly operating result" subtitle="At your expected orders, per format.">
                <ColumnChart ariaLabel="Monthly operating result by format" categories={chartRows.map((x) => FORMATS[x.id].short)} series={[{ name: "Monthly result", color: SERIES[0], values: chartRows.map((x) => x.monthlyResult) }]} />
              </Card>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {results.map((x) => (
              <Card
                key={x.id}
                title={x.name}
                action={<Badge tone={fitTone(x.status)}>{FIT_STATUS_LABEL[x.status]}</Badge>}
                className={cn(x.status === "not_feasible" && "opacity-90")}
              >
                <ul className="space-y-1.5 text-sm text-body">
                  {x.reasons.map((t) => (
                    <li key={t} className="flex gap-2">
                      <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-electric" />
                      {t}
                    </li>
                  ))}
                </ul>
                {x.constraints.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Operational constraints</p>
                    <ul className="mt-1 space-y-1 text-sm text-body">
                      {x.constraints.map((t) => (
                        <li key={t}>• {t}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-success">Advantages</p>
                    <ul className="mt-1 space-y-0.5 text-body">
                      {FORMATS[x.id].pros.map((t) => (
                        <li key={t}>+ {t}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-danger">Disadvantages</p>
                    <ul className="mt-1 space-y-0.5 text-body">
                      {FORMATS[x.id].cons.map((t) => (
                        <li key={t}>− {t}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Card>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted">
            Fit heuristics (which customers each format tends to suit) are general rules of thumb, not market data. A “potentially suitable” format still needs validation on the ground — no format is guaranteed to succeed.
          </p>
        </>
      )}
    </div>
  );
}
