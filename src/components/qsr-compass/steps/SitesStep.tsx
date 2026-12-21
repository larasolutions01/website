"use client";

import { useState } from "react";
import { MapPin, Plus, RotateCcw, Trash2 } from "lucide-react";
import { AUDIENCES, CRITERIA, CRITERION_ORDER, DAYPARTS, DAYPART_HOURS, DAYPART_ORDER, FORMATS, FORMAT_ORDER, INFRA, INFRA_ORDER, PROPERTY_TYPES } from "@/lib/qsr-compass/options";
import { BAND_LABEL, DEFAULT_WEIGHTS, RENT_RATIO_BAD, RENT_RATIO_GOOD, type SiteResult } from "@/lib/qsr-compass/sites";
import { emptySite } from "@/lib/qsr-compass/defaults";
import type { CriterionId, Site } from "@/lib/qsr-compass/types";
import { HoldToConfirm } from "@/components/ui/HoldToConfirm";
import { cn } from "@/lib/utils";
import type { StepProps } from "./ProfileStep";
import { Badge, Callout, Card, CheckField, Chips, EvidenceBadge, NumField, RatingField, SelectField, Segmented, StepHeader, TextField, type Tone } from "../ui";
import { Heatmap } from "../charts";

const bandTone = (s: SiteResult): Tone => (s.blocked ? "bad" : s.band === "strong" ? "good" : s.band === "promising" ? "info" : s.band === "mixed" ? "warn" : s.band === "weak" ? "bad" : "muted");
export const siteBadge = (s: SiteResult) => (s.blocked ? "Blocked" : s.score === null ? "Incomplete" : `${s.score}/100 · ${BAND_LABEL[s.band!]}${s.state === "provisional" ? " (provisional)" : ""}`);

function SiteForm({ site, idx, a, update }: { site: Site; idx: number } & Pick<StepProps, "a" | "update">) {
  const set = <K extends keyof Site>(k: K) => (v: Site[K]) => update((d) => void (d.sites[idx]![k] = v));
  const ev = (id: CriterionId) => (
    <Segmented
      size="sm"
      label={`${CRITERIA[id].short} evidence`}
      value={site.evidence[id]}
      options={[
        ["estimated", "User-estimated"],
        ["verified", "Verified"],
      ]}
      onChange={(v) => update((d) => void (d.sites[idx]!.evidence[id] = v))}
    />
  );
  return (
    <div className="space-y-5">
      <Card title="Location">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <TextField label="Location name" value={site.name} onChange={set("name")} />
          <TextField label="Address or locality" value={site.address} onChange={set("address")} />
          <TextField label="City" value={site.city} placeholder={a.profile.city} onChange={set("city")} />
          <SelectField label="Property type" value={site.propertyType || "—"} options={[["—", "Choose…"], ...PROPERTY_TYPES.map((p) => [p, p] as [string, string])]} onChange={(v) => set("propertyType")(v === "—" ? "" : v)} />
          <SelectField label="Outlet format here" value={site.format} options={FORMAT_ORDER.map((f) => [f, FORMATS[f].name] as [typeof f, string])} onChange={set("format")} />
          <NumField label="Shop area" suffix="sq ft" value={site.areaSqft} onChange={set("areaSqft")} />
        </div>
        <p className="mt-3 text-xs text-muted">Map lookup isn't connected in this version — enter what you know about the site. Everything here is recorded as your own information.</p>
      </Card>

      <Card title="Costs and expected orders" action={ev("financial")}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <NumField label="Monthly rent" prefix="₹" required value={site.rent} onChange={set("rent")} />
          <NumField label="Maintenance / CAM" prefix="₹" value={site.maintenance} onChange={set("maintenance")} />
          <NumField label="Security deposit" prefix="₹" value={site.deposit} onChange={set("deposit")} />
          <NumField label="Estimated fit-out" prefix="₹" value={site.fitOut} onChange={set("fitOut")} />
          <NumField label="Your estimate of orders" hint="per day here" required value={site.expectedOrdersPerDay} onChange={set("expectedOrdersPerDay")} />
        </div>
      </Card>

      <Card title="Customers and competition">
        <div className="space-y-4">
          <div className="flex justify-end">{ev("customer")}</div>
          <Chips label="Customer groups present around the site" value={site.segments} options={AUDIENCES} onChange={set("segments")} />
          <RatingField label="Target-customer footfall you observed" hint="1 = very few, 5 = a lot" value={site.footfallRating} onChange={set("footfallRating")} />
          <TextField label="Footfall observations" multiline maxLength={600} value={site.footfallNotes} placeholder="When you visited, what you counted, what you saw" onChange={set("footfallNotes")} />
          <Chips label="High-demand periods you noticed" value={site.peakPeriods} options={DAYPARTS} order={DAYPART_ORDER} onChange={set("peakPeriods")} />
          <div className="border-t border-line pt-4">
            <div className="mb-3 flex justify-end">{ev("competition")}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <NumField label="Nearby competing restaurants" hint="that you counted" value={site.competitors} onChange={set("competitors")} />
              <RatingField label="How different your offer is" hint="vs. those competitors" value={site.differentiation} onChange={set("differentiation")} />
            </div>
          </div>
        </div>
      </Card>

      <Card title="Access, visibility and delivery">
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-3">
            {ev("access")}
            {ev("delivery")}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <RatingField label="Visibility from the street or walkway" value={site.visibility} onChange={set("visibility")} />
            <RatingField label="Road and pedestrian accessibility" value={site.accessibility} onChange={set("accessibility")} />
            <RatingField label="Parking and pickup" value={site.parking} onChange={set("parking")} />
            <RatingField label="Delivery rider access" value={site.riderAccess} onChange={set("riderAccess")} />
          </div>
        </div>
      </Card>

      <Card title="Infrastructure and permissions" subtitle="Answer only what you've actually checked. “Not checked” is shown as missing evidence, not as a pass." action={ev("infrastructure")}>
        {INFRA_ORDER.map((k) => (
          <CheckField key={k} label={INFRA[k].label} critical={INFRA[k].critical} value={site.infra[k]} onChange={(v) => update((d) => void (d.sites[idx]!.infra[k] = v))} />
        ))}
        <TextField className="mt-3" label="Infrastructure limitations or property restrictions" multiline maxLength={600} value={site.limitations} onChange={set("limitations")} />
      </Card>

      <Card title="DaypartDNA — your footfall counts" subtitle="Target customers counted per hour in each part of the day. Leave blank what you haven't observed.">
        <div className="mb-3">
          <Segmented
            size="sm"
            label="Where these numbers come from"
            value={site.daypartSource}
            options={[
              ["field", "My field observation"],
              ["comparable", "Comparable outlet sales"],
              ["example", "Example data"],
            ]}
            onChange={set("daypartSource")}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {DAYPART_ORDER.map((d) => (
            <NumField key={d} label={DAYPARTS[d]} hint={DAYPART_HOURS[d]} value={site.daypartCounts[d]} onChange={(v) => update((x) => void (x.sites[idx]!.daypartCounts[d] = v))} />
          ))}
        </div>
      </Card>
    </div>
  );
}

export function SitesStep({ a, r, update }: StepProps) {
  const [active, setActive] = useState(0);
  const idx = Math.min(active, a.sites.length - 1);
  const site = a.sites[idx]!;
  const byId = new Map(r.sites.map((s) => [s.id, s]));
  const weightTotal = CRITERION_ORDER.reduce((s, k) => s + (Number.isFinite(a.weights[k]) ? a.weights[k] : 0), 0);
  return (
    <div>
      <StepHeader
        n={3}
        title="Add potential locations"
        intro="Compare up to three candidate sites. Each one is scored 0–100 on six weighted criteria from what you enter. Missing evidence makes a score provisional — it is never counted as zero or as perfect."
      />
      {a.sample && <Callout tone="warn" className="mb-5">The three UrbanBite sites are fictional examples, not real properties. Their rents, ratings and footfall counts are made up to demonstrate the scoring.</Callout>}

      <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Candidate sites">
        {a.sites.map((s, i) => {
          const res = byId.get(s.id);
          return (
            <button
              key={s.id}
              role="tab"
              aria-selected={i === idx}
              type="button"
              onClick={() => setActive(i)}
              className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors", i === idx ? "border-electric bg-electric/[0.06]" : "border-line bg-white hover:border-electric/50")}
            >
              <MapPin aria-hidden className="size-4 text-electric" />
              <span className="max-w-[12rem] truncate font-medium text-fg">{s.name || `Site ${i + 1}`}</span>
              {res && <Badge tone={bandTone(res)}>{res.blocked ? "Blocked" : res.score === null ? "—" : res.score}</Badge>}
            </button>
          );
        })}
        {a.sites.length < 3 && (
          <button
            type="button"
            onClick={() => {
              update((d) => void d.sites.push(emptySite(d.sites.length)));
              setActive(a.sites.length);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-2 text-sm text-body hover:border-electric hover:text-fg"
          >
            <Plus aria-hidden className="size-4" /> Add a site
          </button>
        )}
        {a.sites.length > 1 && (
          <HoldToConfirm
            key={site.id}
            confirmMessage={`Remove ${site.name || "this site"}?`}
            onConfirm={() => {
              update((d) => {
                d.sites.splice(idx, 1);
                if (d.focusSiteId === site.id) d.focusSiteId = "";
                if (d.traction.siteId === site.id) d.traction.siteId = "";
              });
              setActive(0);
            }}
            doneLabel="Removed"
            className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-muted hover:text-danger"
          >
            <Trash2 aria-hidden className="size-4" /> Hold to remove this site
          </HoldToConfirm>
        )}
      </div>

      <SiteForm key={site.id} site={site} idx={idx} a={a} update={update} />

      <Card
        className="mt-5"
        title="Scoring weights"
        subtitle="How much each criterion counts. Weights are rescaled to 100%; delivery is skipped if you don't deliver."
        action={
          <button type="button" onClick={() => update((d) => void (d.weights = { ...DEFAULT_WEIGHTS }))} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
            <RotateCcw aria-hidden className="size-4" /> Default weights
          </button>
        }
      >
        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {CRITERION_ORDER.map((k) => (
            <div key={k}>
              <label className="flex items-center justify-between text-xs font-medium text-body">
                {CRITERIA[k].name}
                <span className="tabular-nums text-fg">{weightTotal > 0 ? Math.round(((a.weights[k] || 0) / weightTotal) * 100) : 0}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={50}
                step={5}
                value={Number.isFinite(a.weights[k]) ? a.weights[k] : 0}
                onChange={(e) => update((d) => void (d.weights[k] = Number(e.target.value)))}
                className="mt-1 w-full accent-electric"
                aria-label={`${CRITERIA[k].name} weight`}
              />
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-5" title="Site comparison" subtitle={`Rent & finance scores 100 when rent + maintenance is ${RENT_RATIO_GOOD}% of estimated sales or less, and 0 at ${RENT_RATIO_BAD}% or more (a rule of thumb).`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-medium">Criterion</th>
                {r.sites.map((s) => (
                  <th key={s.id} className="py-2 pr-3 font-medium text-fg">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CRITERION_ORDER.map((k) => (
                <tr key={k} className="border-b border-line align-top">
                  <th scope="row" className="py-2.5 pr-3 text-left font-medium text-fg">
                    {CRITERIA[k].short}
                    <span className="block text-xs font-normal text-muted">{CRITERIA[k].help}</span>
                  </th>
                  {r.sites.map((s) => {
                    const c = s.criteria.find((x) => x.id === k)!;
                    return (
                      <td key={s.id} className="py-2.5 pr-3">
                        {!c.applicable ? (
                          <span className="text-xs text-muted">Not scored</span>
                        ) : (
                          <>
                            <span className="flex items-center gap-2">
                              <span className="font-display text-lg font-semibold tabular-nums text-fg">{c.score ?? "—"}</span>
                              <EvidenceBadge state={c.evidence} />
                            </span>
                            <span className="mt-0.5 block text-xs text-body">{c.detail}</span>
                            <span className="text-[11px] text-muted">weight {Math.round(c.weight)}%</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <th scope="row" className="py-3 pr-3 text-left font-semibold text-fg">
                  Weighted score
                </th>
                {r.sites.map((s) => (
                  <td key={s.id} className="py-3 pr-3">
                    <Badge tone={bandTone(s)}>{siteBadge(s)}</Badge>
                    <span className="mt-1 block text-xs text-muted">
                      Evidence {s.completeness}% · verified {s.verifiedPct}%
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {r.sites.map((s) => (
          <Card key={s.id} title={s.name} action={<Badge tone={bandTone(s)}>{siteBadge(s)}</Badge>}>
            <p className="text-sm font-medium text-fg">{s.recommendation}</p>
            {[
              ["Main advantages", s.advantages, "text-success"],
              ["Main disadvantages", s.disadvantages, "text-danger"],
              ["Financial risks", s.financialRisks, "text-danger"],
              ["Operational restrictions", s.restrictions, "text-[#a86a00]"],
              ["Missing evidence", s.missing, "text-[#a86a00]"],
            ].map(([t, items, cls]) =>
              (items as string[]).length ? (
                <div key={t as string} className="mt-3">
                  <p className={cn("text-xs font-semibold uppercase tracking-wide", cls as string)}>{t as string}</p>
                  <ul className="mt-1 space-y-1 text-xs text-body">
                    {(items as string[]).map((x) => (
                      <li key={x}>• {x}</li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          </Card>
        ))}
      </div>

      <Card className="mt-5" title="DaypartDNA — when demand may come" subtitle="Target customers per hour, from your counts. Hatched cells were not observed. Darker = busier, relative to the busiest count across all sites.">
        <Heatmap
          unit="per hour"
          columns={DAYPART_ORDER.map((d) => ({ label: DAYPARTS[d], sub: DAYPART_HOURS[d] }))}
          rows={r.dayparts.map((d) => ({
            label: d.name,
            note: d.source === "example" ? "Example data" : d.source === "comparable" ? "Comparable sales" : d.observed.length ? "Your observation" : "Not observed",
            values: DAYPART_ORDER.map((x) => d.values[x]),
            intensity: DAYPART_ORDER.map((x) => d.intensity[x]),
          }))}
        />
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          {r.dayparts.map((d) => (
            <div key={d.siteId} className="rounded-xl border border-line p-4 text-sm">
              <p className="font-semibold text-fg">{d.name}</p>
              {d.peaks.length ? (
                <p className="mt-1 text-body">
                  Possible peaks: <strong className="text-fg">{d.peaks.map((x) => DAYPARTS[x]).join(", ")}</strong>
                  {d.activeHours.length > 0 && <> · suggested hours cover {d.activeHours.map((x) => DAYPARTS[x].toLowerCase()).join(", ")}</>}.
                </p>
              ) : (
                <p className="mt-1 text-body">No counts yet — no demand pattern is shown until you observe the site.</p>
              )}
              {[...d.staffing, ...d.menu].length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-body">
                  {[...d.staffing, ...d.menu].map((x) => (
                    <li key={x}>• {x}</li>
                  ))}
                </ul>
              )}
              {d.hypotheses.length > 0 && (
                <div className="mt-2 rounded-lg bg-section-tint p-2.5 text-xs text-body">
                  <p className="font-semibold text-fg">Hypotheses to test (not measured data)</p>
                  {d.hypotheses.map((h) => (
                    <p key={h} className="mt-0.5">
                      {h}
                    </p>
                  ))}
                </div>
              )}
              <p className="mt-2 text-xs font-semibold text-fg">Field-research plan</p>
              <ul className="mt-1 space-y-1 text-xs text-body">
                {d.fieldPlan.map((x) => (
                  <li key={x}>• {x}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
