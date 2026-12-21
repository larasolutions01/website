"use client";

import { useState } from "react";
import { Wand2 } from "lucide-react";
import { breakEvenSeries, defaultScenarios, SCENARIO_LABEL, type ScenarioKey } from "@/lib/qsr-compass/finance";
import { effectiveMix } from "@/lib/qsr-compass/formats";
import { CHANNEL_ORDER } from "@/lib/qsr-compass/options";
import type { Finance, ScenarioInput } from "@/lib/qsr-compass/types";
import { cn } from "@/lib/utils";
import type { StepProps } from "./ProfileStep";
import { Callout, Card, NumField, SelectField, Stat, StepHeader, inr, lakh, signedInr, SERIES } from "../ui";
import { BarList, ColumnChart, LineChart, Tornado, compact } from "../charts";
import { UnitEconomics } from "../UnitEconomics";

const SC_KEYS: ScenarioKey[] = ["conservative", "base", "optimistic"];

export function FinanceStep({ a, r, update }: StepProps) {
  const f = a.finance;
  const fin = r.finance;
  const [fillFrom, setFillFrom] = useState(a.focusSiteId || r.focusSiteId || a.sites[0]?.id || "");
  const setFixed = (k: keyof Finance["fixed"]) => (v: number) => update((d) => void (d.finance.fixed[k] = v));
  const setInv = (k: keyof Finance["investment"]) => (v: number) => update((d) => void (d.finance.investment[k] = v));
  const setSc = (s: "conservative" | "optimistic", k: keyof ScenarioInput) => (v: number) => update((d) => void (d.finance.scenarios[s][k] = v));

  const fill = () => {
    const site = a.sites.find((s) => s.id === fillFrom);
    if (!site) return;
    update((d) => {
      const fmt = d.formats[site.format];
      const mix = effectiveMix(d, site.format);
      const keep = (cur: number, v: number) => (Number.isFinite(v) ? v : cur);
      d.finance.fixed.rent = keep(d.finance.fixed.rent, site.rent);
      d.finance.fixed.maintenance = keep(d.finance.fixed.maintenance, site.maintenance);
      d.finance.fixed.salaries = keep(d.finance.fixed.salaries, fmt.salaries);
      d.finance.fixed.utilities = keep(d.finance.fixed.utilities, fmt.utilities);
      d.finance.investment.deposit = keep(d.finance.investment.deposit, site.deposit);
      d.finance.investment.interiors = keep(d.finance.investment.interiors, site.fitOut);
      d.finance.ordersPerDay = keep(d.finance.ordersPerDay, site.expectedOrdersPerDay);
      if (Object.values(mix).some((v) => v > 0)) for (const c of CHANNEL_ORDER) d.finance.channels[c].sharePct = mix[c];
      d.focusSiteId = site.id;
      if (Number.isFinite(d.finance.ordersPerDay)) {
        const s = defaultScenarios(d.finance.ordersPerDay);
        d.finance.scenarios.conservative.ordersPerDay = s.conservative.ordersPerDay;
        d.finance.scenarios.optimistic.ordersPerDay = s.optimistic.ordersPerDay;
      }
    });
  };

  const be = fin.breakEven;
  const beLabel = !fin.ok ? "Incomplete" : be.kind === "orders" ? `${Math.ceil(be.perDay)} / day` : be.kind === "zero" ? "0 / day" : "Not reachable";
  const series = fin.ok ? breakEvenSeries(f, fin) : [];
  const sens = r.sensitivity;
  const sc = r.scenarios;

  return (
    <div>
      <StepHeader
        n={4}
        title="Analyze financial feasibility"
        intro="ProfitGate works out what each order really earns, your monthly fixed costs and the orders a day you need to break even — with every formula visible. These are operating estimates under your assumptions, not audited profit."
      />
      {a.sample && <Callout tone="warn" className="mb-5">UrbanBite figures are fictional assumptions for demonstration. Real rents, salaries and costs vary — use your own quotes.</Callout>}

      {a.sites.length > 0 && (
        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-electric/20 bg-electric/[0.04] p-4">
          <SelectField label="Fill costs from a candidate site" className="min-w-[16rem]" value={fillFrom} options={a.sites.map((s) => [s.id, s.name || "Untitled site"] as [string, string])} onChange={setFillFrom} />
          <button type="button" onClick={fill} className="inline-flex h-10 items-center gap-2 rounded-lg bg-electric px-4 text-sm font-semibold text-white hover:bg-electric-deep">
            <Wand2 aria-hidden className="size-4" /> Use this site&apos;s figures
          </button>
          <p className="basis-full text-xs text-muted">Copies the site&apos;s rent, maintenance, deposit, fit-out and expected orders, plus its format&apos;s salaries, utilities and channel mix. Blank site fields don&apos;t overwrite yours.</p>
        </div>
      )}

      <div className="space-y-5">
        <Card title="Revenue">
          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            <NumField label="Expected orders per day" required value={f.ordersPerDay} onChange={(v) => update((d) => void (d.finance.ordersPerDay = v))} />
            <NumField label="Operating days per month" max={31} required value={f.daysPerMonth} onChange={(v) => update((d) => void (d.finance.daysPerMonth = v))} />
            <NumField label="Target monthly operating result" prefix="₹" hint="optional" value={f.targetResult} onChange={(v) => update((d) => void (d.finance.targetResult = v))} />
          </div>
          <UnitEconomics a={a} r={r} update={update} showShare />
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Fixed monthly costs">
            <div className="grid gap-3 sm:grid-cols-2">
              <NumField label="Rent" prefix="₹" required value={f.fixed.rent} onChange={setFixed("rent")} />
              <NumField label="Maintenance / CAM" prefix="₹" value={f.fixed.maintenance} onChange={setFixed("maintenance")} />
              <NumField label="Salaries" prefix="₹" required value={f.fixed.salaries} onChange={setFixed("salaries")} />
              <NumField label="Utilities" prefix="₹" required value={f.fixed.utilities} onChange={setFixed("utilities")} />
              <NumField label="Software subscriptions" prefix="₹" value={f.fixed.software} onChange={setFixed("software")} />
              <NumField label="Licences & compliance" hint="monthly share" prefix="₹" value={f.fixed.licences} onChange={setFixed("licences")} />
              <NumField label="Marketing overhead" prefix="₹" value={f.fixed.marketing} onChange={setFixed("marketing")} />
              <NumField label="Other monthly expenses" prefix="₹" value={f.fixed.other} onChange={setFixed("other")} />
            </div>
          </Card>
          <Card title="Opening investment">
            <div className="grid gap-3 sm:grid-cols-2">
              <NumField label="Security deposit" hint="recoverable" prefix="₹" value={f.investment.deposit} onChange={setInv("deposit")} />
              <NumField label="Kitchen equipment" prefix="₹" value={f.investment.equipment} onChange={setInv("equipment")} />
              <NumField label="Interiors & fit-out" prefix="₹" value={f.investment.interiors} onChange={setInv("interiors")} />
              <NumField label="Initial inventory" prefix="₹" value={f.investment.inventory} onChange={setInv("inventory")} />
              <NumField label="Launch marketing" prefix="₹" value={f.investment.launchMarketing} onChange={setInv("launchMarketing")} />
              <NumField label="Working capital reserve" prefix="₹" value={f.investment.workingCapital} onChange={setInv("workingCapital")} />
              <NumField label="Other opening expenses" prefix="₹" value={f.investment.other} onChange={setInv("other")} />
              <NumField label="Ramp-up to expected orders" suffix="months" max={24} value={f.rampMonths} onChange={(v) => update((d) => void (d.finance.rampMonths = v))} />
            </div>
          </Card>
        </div>

        {!fin.ok && (
          <Callout tone="warn">
            <p className="font-semibold">Results appear once these are filled in:</p>
            <p>{fin.missing.join(", ")}.</p>
          </Callout>
        )}
        {fin.warnings.map((w) => (
          <Callout key={w} tone="info">
            {w}
          </Callout>
        ))}

        {fin.ok && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Contribution per order" value={inr(fin.contributionPerOrder)} tone={fin.contributionPerOrder > 0 ? undefined : "bad"} note={`${inr(fin.netPerOrder)} net − ${inr(fin.variablePerOrder)} variable`} />
              <Stat label="Monthly fixed costs" value={inr(fin.fixedMonthly)} />
              <Stat label="Operating break-even" value={beLabel} tone={be.kind === "none" ? "bad" : be.kind === "orders" && f.ordersPerDay < be.perDay ? "warn" : "good"} note={be.kind === "none" ? "Orders don't cover variable costs, so no volume breaks even" : `Fixed ÷ (contribution × ${f.daysPerMonth} days)`} />
              <Stat label="Monthly operating result" value={signedInr(fin.operatingResult)} tone={fin.operatingResult >= 0 ? "good" : "bad"} note="Before tax, interest, depreciation and owner's pay (unless in salaries)" />
              <Stat label="Monthly sales (net of GST)" value={lakh(fin.monthlySales)} note={`${Math.round(fin.monthlyOrders).toLocaleString("en-IN")} orders · billing ${lakh(fin.monthlyBilling)}`} />
              <Stat label="Gross contribution / month" value={lakh(fin.monthlyContribution)} note={`${fin.marginPct.toFixed(0)}% of net sales`} />
              <Stat label="Cash needed to open" value={lakh(fin.investment.totalCash)} note={`${lakh(fin.investment.setupSpend)} setup + ${lakh(fin.investment.deposit)} deposit + ${lakh(fin.investment.workingCapital)} reserve`} />
              <Stat
                label="Payback of setup spend"
                value={fin.paybackWithRampMonths === null ? "Over 5 years" : `${fin.paybackWithRampMonths} months`}
                tone={fin.paybackWithRampMonths === null ? "bad" : undefined}
                note={fin.paybackMonths !== null ? `${fin.paybackMonths.toFixed(1)} months at full volume; deposit excluded (recoverable)` : "Monthly result isn't positive"}
              />
            </div>
            {fin.targetOrdersPerDay !== null && Number.isFinite(f.targetResult) && f.targetResult > 0 && (
              <Callout tone="info">
                To make {inr(f.targetResult)} a month you need about <strong>{Math.ceil(fin.targetOrdersPerDay)} orders a day</strong> on these assumptions.
              </Callout>
            )}

            <div className="grid gap-5 lg:grid-cols-2">
              <Card title="Revenue vs cost" subtitle="Monthly net sales and total costs at different daily order volumes.">
                <LineChart
                  ariaLabel="Break-even chart"
                  xLabel="Orders per day"
                  series={[
                    { name: "Net sales", color: SERIES[0], points: series.map((p) => ({ x: p.orders, y: p.sales })) },
                    { name: "Total cost", color: SERIES[1], points: series.map((p) => ({ x: p.orders, y: p.cost })) },
                  ]}
                  marker={be.kind === "orders" ? { x: be.perDay, label: `Break-even ${Math.ceil(be.perDay)}/day` } : undefined}
                />
              </Card>
              <Card title="Where the money goes" subtitle="Monthly costs at expected orders.">
                <BarList rows={[...fin.composition].filter((c) => c.value > 0).sort((x, y) => y.value - x.value).map((c) => ({ label: c.label, value: c.value, note: `${((c.value / Math.max(1, fin.monthlySales)) * 100).toFixed(1)}% of net sales` }))} format={inr} />
              </Card>
            </div>

            <Card title="Channel margins">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-muted">
                      {["Channel", "Share", "Net order value", "Ingredients", "Packaging", "Platform + fees", "Discount", "Other", "Contribution"].map((h) => (
                        <th key={h} className="py-2 pr-3 font-medium last:text-right">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {fin.channels.map((c) => (
                      <tr key={c.channel} className="border-b border-line last:border-0 tabular-nums">
                        <td className="py-2 pr-3 font-medium text-fg">{({ dine_in: "Dine-in", takeaway: "Takeaway", direct_delivery: "Direct delivery", aggregator: "Aggregators" } as const)[c.channel]}</td>
                        <td className="py-2 pr-3">{Math.round(c.share * 100)}%</td>
                        <td className="py-2 pr-3">{inr(c.net)}</td>
                        <td className="py-2 pr-3">{inr(c.food)}</td>
                        <td className="py-2 pr-3">{inr(c.packaging)}</td>
                        <td className="py-2 pr-3">{inr(c.platform + c.paymentFee + c.delivery)}</td>
                        <td className="py-2 pr-3">{inr(c.discount)}</td>
                        <td className="py-2 pr-3">{inr(c.labor + c.other)}</td>
                        <td className={cn("py-2 text-right font-semibold", c.contribution < 0 ? "text-danger" : "text-fg")}>
                          {inr(c.contribution)} <span className="font-normal text-muted">({c.marginPct.toFixed(0)}%)</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="Three scenarios" subtitle="Change the conservative and optimistic assumptions. These are what-if cases you define — not statistical predictions or confidence levels.">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-medium">Assumption</th>
                      {SC_KEYS.map((k) => (
                        <th key={k} className="py-2 pr-3 font-medium text-fg">
                          {SCENARIO_LABEL[k]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["ordersPerDay", "Orders per day", "", ""],
                        ["aovChangePct", "Order value change", "", "%"],
                        ["foodCostDelta", "Ingredient cost change", "", "pts"],
                        ["aggregatorDelta", "Aggregator deduction change", "", "pts"],
                        ["rentChangePct", "Rent change", "", "%"],
                      ] as [keyof ScenarioInput, string, string, string][]
                    ).map(([k, label, , unit]) => (
                      <tr key={k} className="border-b border-line">
                        <th scope="row" className="py-2 pr-3 text-left font-medium text-fg">
                          {label}
                        </th>
                        <td className="py-2 pr-3">
                          <NumField label={`Conservative ${label}`} className="[&_label]:sr-only" suffix={unit} min={-100} value={f.scenarios.conservative[k]} onChange={setSc("conservative", k)} />
                        </td>
                        <td className="py-2 pr-3 text-body tabular-nums">{k === "ordersPerDay" ? Math.round(f.ordersPerDay) : `0${unit ? ` ${unit}` : ""}`}</td>
                        <td className="py-2 pr-3">
                          <NumField label={`Optimistic ${label}`} className="[&_label]:sr-only" suffix={unit} min={-100} value={f.scenarios.optimistic[k]} onChange={setSc("optimistic", k)} />
                        </td>
                      </tr>
                    ))}
                    {(
                      [
                        ["Contribution / order", (x: typeof fin) => inr(x.contributionPerOrder)],
                        ["Monthly operating result", (x: typeof fin) => signedInr(x.operatingResult)],
                        ["Break-even / day", (x: typeof fin) => (x.breakEven.kind === "orders" ? `${Math.ceil(x.breakEven.perDay)}` : x.breakEven.kind === "zero" ? "0" : "Not reachable")],
                        ["Payback incl. ramp-up", (x: typeof fin) => (x.paybackWithRampMonths === null ? "Over 5 years" : `${x.paybackWithRampMonths} months`)],
                      ] as [string, (x: typeof fin) => string][]
                    ).map(([label, fn]) => (
                      <tr key={label} className="border-b border-line bg-section-tint/40 last:border-0">
                        <th scope="row" className="py-2 pr-3 text-left font-semibold text-fg">
                          {label}
                        </th>
                        {SC_KEYS.map((k) => (
                          <td key={k} className="py-2 pr-3 font-semibold tabular-nums text-fg">
                            {sc[k].ok ? fn(sc[k]) : "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={() => update((d) => void (d.finance.scenarios = defaultScenarios(d.finance.ordersPerDay)))} className="mt-3 text-sm text-electric hover:underline">
                Reset scenarios from the base case
              </button>
              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-semibold text-fg">Monthly operating result</p>
                  <ColumnChart ariaLabel="Monthly operating result by scenario" categories={SC_KEYS.map((k) => SCENARIO_LABEL[k])} series={[{ name: "Monthly result", color: SERIES[0], values: SC_KEYS.map((k) => (sc[k].ok ? sc[k].operatingResult : null)) }]} />
                </div>
                <div>
                  <p className="mb-2 text-sm font-semibold text-fg">Cumulative cash after opening</p>
                  <LineChart
                    ariaLabel="Cumulative cash by scenario"
                    xLabel="Months after opening"
                    series={SC_KEYS.filter((k) => sc[k].ok).map((k, i) => ({ name: SCENARIO_LABEL[k], color: SERIES[[1, 0, 2][SC_KEYS.indexOf(k)] ?? i] ?? SERIES[0], points: sc[k].cashCurve.map((y, m) => ({ x: m, y })) }))}
                  />
                  <p className="mt-1 text-xs text-muted">Starts at minus the setup spend; payback is where a line crosses zero. Includes the {f.rampMonths}-month ramp-up.</p>
                </div>
              </div>
            </Card>

            <Card title="Sensitivity" subtitle="How the monthly operating result moves when one thing changes and everything else stays the same.">
              <div className="grid gap-6 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-semibold text-fg">Biggest drivers (each ±20%)</p>
                  <Tornado rows={sens.tornado} format={(v) => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${compact(Math.abs(v))}`} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  {(
                    [
                      ["Rent increases", sens.rent],
                      ["Order volume", sens.orders],
                      ["Aggregator deduction", a.profile.channels.includes("aggregator") ? sens.aggregator : []],
                    ] as const
                  )
                    .filter(([, rows]) => rows.length)
                    .map(([t, rows]) => (
                      <div key={t}>
                        <p className="mb-1 text-sm font-semibold text-fg">{t}</p>
                        <table className="w-full text-xs tabular-nums">
                          <tbody>
                            {rows.map((p) => (
                              <tr key={p.label} className="border-b border-line last:border-0">
                                <td className="py-1 pr-2 text-body">{p.label}</td>
                                <td className={cn("py-1 pr-2 text-right", p.result < 0 ? "text-danger" : "text-fg")}>{signedInr(p.result)}</td>
                                <td className="py-1 text-right text-muted">BE {p.breakEven.kind === "orders" ? Math.ceil(p.breakEven.perDay) : p.breakEven.kind === "zero" ? 0 : "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                </div>
              </div>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
