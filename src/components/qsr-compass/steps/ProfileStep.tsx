"use client";

import { Lightbulb } from "lucide-react";
import { AUDIENCES, CATEGORIES, CHANNELS, CHANNEL_ORDER, DAYPARTS, DAYPART_ORDER, PRICES, STAGES } from "@/lib/qsr-compass/options";
import type { Analysis } from "@/lib/qsr-compass/types";
import type { Report } from "@/lib/qsr-compass/report";
import { Card, Chips, NumField, SelectField, Segmented, StepHeader, TextField } from "../ui";

export type Updater = (fn: (d: Analysis) => void) => void;
export interface StepProps {
  a: Analysis;
  r: Report;
  update: Updater;
  go: (step: number) => void;
}

/** Tips that change with the concept — the same inputs drive later steps. */
function tips(a: Analysis): string[] {
  const p = a.profile;
  const out: string[] = [];
  if (p.price === "budget" && p.channels.includes("aggregator")) out.push("Budget pricing with delivery apps: commission takes a larger share of low-value orders, so check delivery margins carefully in step 4.");
  if (p.price === "premium") out.push("Premium pricing usually needs a stronger in-store experience; FormatFit gives dine-in more credit for premium concepts.");
  if (p.audiences.includes("office")) out.push("Office crowds: weekday lunch speed matters most; count lunch footfall at each site, and expect quieter weekends.");
  if (p.audiences.includes("students")) out.push("Students are price-sensitive and busiest in afternoons and evenings during term time.");
  if (p.audiences.includes("families")) out.push("Families favour seating, evenings and weekends — compact counters and cloud kitchens score lower for them.");
  if (p.audiences.includes("delivery") || (p.channels.includes("aggregator") && !p.channels.includes("dine_in")))
    out.push("Delivery-led concepts depend on app ratings and commission — rider access is scored for each site.");
  if (["tea_snacks", "bakery"].includes(p.category)) out.push("Simple, fast menus can work from a compact counter with a small team.");
  if (["pizza", "fried_chicken", "burger", "indian_qsr"].includes(p.category)) out.push("Your menu needs a proper kitchen line (fryers, griddle or oven) — ventilation and power are checked for each site.");
  if (p.stage === "relocation") out.push("Relocating: enter your current outlet's sales by daypart as comparable data — it's stronger evidence than estimates.");
  if (p.stage === "another" || p.stage === "growth") out.push("You already have sales history: use your real order values and food cost %, and mark them as verified.");
  return out.slice(0, 4);
}

export function ProfileStep({ a, update }: StepProps) {
  const p = a.profile;
  const t = tips(a);
  return (
    <div>
      <StepHeader n={1} title="Define your QSR" intro="Tell us about the concept. These answers shape the formats suggested, how each site is scored, and the launch plan." />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <Card title="The business">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Business name" hint="optional" value={p.businessName} placeholder="e.g. your brand name" onChange={(v) => update((d) => void (d.profile.businessName = v))} />
              <SelectField label="Restaurant category" value={p.category} options={CATEGORIES} onChange={(v) => update((d) => void (d.profile.category = v))} />
              {p.category === "other" && <TextField label="Describe the concept" value={p.categoryOther} onChange={(v) => update((d) => void (d.profile.categoryOther = v))} />}
              <SelectField label="Business stage" value={p.stage} options={STAGES} onChange={(v) => update((d) => void (d.profile.stage = v))} />
            </div>
          </Card>
          <Card title="Where">
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField label="Country" value={p.country} onChange={(v) => update((d) => void (d.profile.country = v))} />
              <TextField label="City" value={p.city} placeholder="e.g. Pune" onChange={(v) => update((d) => void (d.profile.city = v))} />
              <TextField label="Locality" hint="optional" value={p.locality} placeholder="Area you're considering" onChange={(v) => update((d) => void (d.profile.locality = v))} />
            </div>
          </Card>
          <Card title="Customers and money">
            <div className="space-y-5">
              <Chips label="Target customers" hint="choose all that apply" value={p.audiences} options={AUDIENCES} onChange={(v) => update((d) => void (d.profile.audiences = v))} />
              <Segmented
                label="Price positioning"
                value={p.price}
                options={Object.entries(PRICES) as [typeof p.price, string][]}
                onChange={(v) => update((d) => void (d.profile.price = v))}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField
                  label="Expected average order value"
                  hint="what a customer pays"
                  prefix="₹"
                  required
                  value={p.aov}
                  onChange={(v) =>
                    update((d) => {
                      d.profile.aov = v;
                      // Pre-fill channel order values the visitor hasn't set yet.
                      if (Number.isFinite(v)) for (const c of CHANNEL_ORDER) if (!Number.isFinite(d.finance.channels[c].aov)) d.finance.channels[c].aov = v;
                    })
                  }
                />
                <NumField label="Startup investment budget" hint="all money available to open" prefix="₹" required value={p.budget} onChange={(v) => update((d) => void (d.profile.budget = v))} />
              </div>
              <Chips
                label="Primary sales channels"
                value={p.channels}
                options={CHANNELS}
                order={CHANNEL_ORDER}
                onChange={(v) =>
                  update((d) => {
                    d.profile.channels = v;
                    // A channel you no longer use carries no orders in the model.
                    for (const c of CHANNEL_ORDER) if (!v.includes(c)) d.finance.channels[c].sharePct = 0;
                  })
                }
              />
              <Chips label="Times of day you plan to serve" value={p.dayparts} options={DAYPARTS} order={DAYPART_ORDER} onChange={(v) => update((d) => void (d.profile.dayparts = v))} />
            </div>
          </Card>
        </div>
        <aside className="space-y-4">
          <div className="rounded-2xl border border-electric/20 bg-gradient-to-br from-electric/[0.06] to-aqua/[0.06] p-5">
            <p className="flex items-center gap-2 font-semibold text-fg">
              <Lightbulb aria-hidden className="size-4 text-electric" /> What your answers change
            </p>
            {t.length ? (
              <ul className="mt-3 space-y-2.5 text-sm text-body">
                {t.map((x) => (
                  <li key={x} className="flex gap-2">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-electric" />
                    {x}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-body">Choose your customers and channels to see how they shape the analysis.</p>
            )}
          </div>
          <div className="rounded-2xl border border-line bg-white p-5 text-sm text-body">
            <p className="font-semibold text-fg">Your data stays with you</p>
            <p className="mt-1">Everything is calculated in your browser and saved only on this device. Nothing is sent to LARA unless you choose to request a consultation.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
