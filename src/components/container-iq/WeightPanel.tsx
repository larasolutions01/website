"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, SlidersHorizontal } from "lucide-react";
import type { PlanResult } from "@/lib/container-iq/plan";
import { DEFAULT_INDICATORS, type Indicators } from "@/lib/container-iq/weight";
import { containerMm } from "@/lib/container-iq/packing";
import { kindOf } from "@/lib/container-iq/containers";
import { fmt } from "./viz";

const BLUE = "#2a78d6";
const TRACK = "#cde2fb";
const SIDE_COLORS = ["#2a78d6", "#eb6834"];

export function WeightPanel({ result, onIndicators }: { result: PlanResult; onIndicators: (i: Indicators) => void }) {
  const w = result.weight;
  const d = containerMm(result.container);
  const fr = kindOf(result.container) === "flat_rack";
  const ends = fr ? { front: "Front end", rear: "Rear end" } : { front: "Front wall", rear: "Doors" };
  const [draft, setDraft] = useState<Indicators>(result.indicators);

  if (!w.com) return <p className="text-sm text-muted">No cargo was placed, so there is no weight distribution to show.</p>;

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const clean: Indicators = {
      zoneSharePct: Math.min(100, Math.max(1, Number(draft.zoneSharePct) || DEFAULT_INDICATORS.zoneSharePct)),
      lateralImbalancePct: Math.min(100, Math.max(1, Number(draft.lateralImbalancePct) || DEFAULT_INDICATORS.lateralImbalancePct)),
      footprintLoadKgPerM2: Math.max(1, Number(draft.footprintLoadKgPerM2) || DEFAULT_INDICATORS.footprintLoadKgPerM2),
      lineLoadPct: Math.min(1000, Math.max(1, Number(draft.lineLoadPct) || DEFAULT_INDICATORS.lineLoadPct)),
    };
    setDraft(clean);
    onIndicators(clean);
  };

  const comPct = w.comLengthPct!;
  const lateral = w.comLateralOffset!;
  const sideRows = [
    { label: "Left side", kg: w.sides.leftKg, pct: w.sides.leftPct },
    { label: "Right side", kg: w.sides.rightKg, pct: w.sides.rightPct },
  ];

  return (
    <div className="space-y-6">
      <p className="text-sm text-body">
        Placed cargo weight: <strong className="text-fg">{fmt.kg(w.totalKg)}</strong>. These figures describe where the planned cargo sits — they are not axle-load, floor-rating or
        stability checks.
      </p>

      {/* Zones */}
      <section aria-labelledby="ciq-zones">
        <h3 id="ciq-zones" className="text-sm font-semibold text-fg">
          Weight by zone (front → {fr ? "rear end" : "doors"})
        </h3>
        <ul className="mt-3 space-y-2.5">
          {w.zones.map((z) => {
            const flagged = w.flags.zone === z.id;
            return (
              <li key={z.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="flex items-center gap-1.5 text-fg">
                    {z.label}
                    {flagged && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#fab219]/20 px-2 py-0.5 text-[11px] font-semibold text-[#8a5a00]">
                        <AlertTriangle aria-hidden className="size-3" /> Above indicator
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums text-muted">
                    <strong className="text-fg">{fmt.kg(z.kg)}</strong> · {fmt.pct(z.pct)}
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full" style={{ background: TRACK }}>
                  <div className="h-2 rounded-full" style={{ width: `${z.pct > 0 ? Math.max(1.5, z.pct) : 0}%`, background: BLUE }} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Centre of mass */}
      <section aria-labelledby="ciq-com">
        <h3 id="ciq-com" className="text-sm font-semibold text-fg">
          Centre of mass
        </h3>
        <div className="relative mt-3 h-10 rounded-lg border border-line bg-[#f1f5fb]" role="img" aria-label={`Centre of mass at ${comPct.toFixed(0)}% of the length from the ${ends.front.toLowerCase()}`}>
          <span aria-hidden className="absolute inset-y-0 left-1/3 w-px bg-line-strong" />
          <span aria-hidden className="absolute inset-y-0 left-2/3 w-px bg-line-strong" />
          <span aria-hidden className="absolute inset-y-0 right-0 w-1 rounded-r-lg" style={{ background: fr ? "#52514e" : "#2864ff" }} />
          <span aria-hidden className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-white" style={{ left: `${comPct}%` }} />
          <span aria-hidden className="absolute -bottom-5 left-0 text-[10px] text-muted">
            {ends.front}
          </span>
          <span aria-hidden className="absolute -bottom-5 right-0 text-[10px] text-muted">
            {ends.rear}
          </span>
        </div>
        <dl className="mt-7 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-lg bg-section-tint p-3">
            <dt className="text-xs text-muted">Along the length</dt>
            <dd className="mt-0.5 text-fg">
              {fmt.m(w.com.x)} from the front ({comPct.toFixed(0)}%)
            </dd>
          </div>
          <div className="rounded-lg bg-section-tint p-3">
            <dt className="text-xs text-muted">Across the width</dt>
            <dd className="mt-0.5 text-fg">{Math.abs(lateral) < 5 ? "On the centreline" : `${fmt.cm(Math.abs(lateral))} ${lateral > 0 ? "left" : "right"} of centre`}</dd>
          </div>
          <div className="rounded-lg bg-section-tint p-3">
            <dt className="text-xs text-muted">Height above {fr ? "deck" : "floor"}</dt>
            <dd className="mt-0.5 text-fg">{fmt.m(w.com.z)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-muted">
          Container centre: {fmt.m(d.L / 2)} from the {ends.front.toLowerCase()}.{fr ? " On a flat rack, keep the centre of gravity low and close to the middle." : ""}
        </p>
      </section>

      {/* Left / right */}
      <section aria-labelledby="ciq-sides">
        <h3 id="ciq-sides" className="text-sm font-semibold text-fg">
          Left / right balance <span className="font-normal text-muted">(seen from the doors)</span>
        </h3>
        <div className="mt-3 flex h-7 gap-[2px] overflow-hidden rounded" role="img" aria-label={`Left ${fmt.pct(w.sides.leftPct)}, right ${fmt.pct(w.sides.rightPct)}`}>
          {sideRows.map((r, i) =>
            r.pct > 0 ? (
              <div key={r.label} className="flex items-center rounded px-2 text-xs font-semibold text-white" style={{ width: `${r.pct}%`, background: SIDE_COLORS[i] }}>
                {r.pct >= 14 ? fmt.pct(r.pct) : ""}
              </div>
            ) : null,
          )}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-body">
          {sideRows.map((r, i) => (
            <li key={r.label} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: SIDE_COLORS[i] }} />
              {r.label}: {fmt.kg(r.kg)} ({fmt.pct(r.pct)})
            </li>
          ))}
        </ul>
        {w.flags.lateral && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[#8a5a00]">
            <AlertTriangle aria-hidden className="size-3.5" /> More weight on the {w.flags.lateral} side than the planning indicator allows.
          </p>
        )}
      </section>

      {/* Load per metre of length */}
      {w.lineLoad.evenKgPerM !== null && (
        <section aria-labelledby="ciq-line">
          <h3 id="ciq-line" className="text-sm font-semibold text-fg">
            Load per metre of length
          </h3>
          <p className="mt-1 text-xs text-muted">
            The full payload only applies when it&apos;s spread evenly ({fmt.kg(w.lineLoad.evenKgPerM)} per metre here). A higher local load needs spreading
            {fr ? " with timber bedding" : ""} and a check of the {fr ? "flat rack's" : "container's"} concentrated-load limits.
          </p>
          {(() => {
            const ref = (w.lineLoad.evenKgPerM * result.indicators.lineLoadPct) / 100;
            const scale = Math.max(ref, w.lineLoad.peakKgPerM) * 1.1;
            return (
              <div className="relative mt-3 h-3 rounded-full" style={{ background: TRACK }} role="img" aria-label={`Peak ${fmt.int(w.lineLoad.peakKgPerM)} kg per metre; indicator ${fmt.int(ref)} kg per metre`}>
                <div className="h-3 rounded-full" style={{ width: `${(w.lineLoad.peakKgPerM / scale) * 100}%`, background: w.flags.lineLoad ? "#e34948" : BLUE }} />
                <span aria-hidden className="absolute -top-1 h-5 w-0.5 bg-ink" style={{ left: `${(ref / scale) * 100}%` }} />
              </div>
            );
          })()}
          <p className={`mt-2 flex items-center gap-1.5 text-sm ${w.flags.lineLoad ? "text-[#8f2020]" : "text-body"}`}>
            {w.flags.lineLoad && <AlertTriangle aria-hidden className="size-3.5" />}
            Peak {fmt.kg(w.lineLoad.peakKgPerM)}/m, {fmt.m(w.lineLoad.from)}–{fmt.m(w.lineLoad.to)} from the {ends.front.toLowerCase()}
            {w.flags.lineLoad ? " — above the planning indicator" : ""}
          </p>
        </section>
      )}

      {w.heavyFootprints.length > 0 && (
        <section aria-labelledby="ciq-footprint">
          <h3 id="ciq-footprint" className="text-sm font-semibold text-fg">
            Heavy footprints
          </h3>
          <ul className="mt-2 space-y-1 text-sm text-body">
            {w.heavyFootprints.slice(0, 6).map((h) => (
              <li key={h.stackId} className="flex items-center gap-1.5">
                <AlertTriangle aria-hidden className="size-3.5 text-[#a86a00]" /> Stack #{h.stackId} ({h.name}): {fmt.int(h.kgPerM2)} kg/m²
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="rounded-xl border border-line p-4">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-fg">
          <SlidersHorizontal aria-hidden className="size-4" /> Planning indicators (configurable)
        </summary>
        <p className="mt-2 text-xs text-muted">
          These are prompts to look closer, not safety limits. Set them to match your own procedures, carrier rules or the equipment you use.
        </p>
        <form onSubmit={apply} className="mt-3 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["zoneSharePct", "Max % of weight in one third", "%"],
              ["lateralImbalancePct", "Max left/right difference", "pts"],
              ["footprintLoadKgPerM2", "Max load on a footprint", "kg/m²"],
              ["lineLoadPct", "Max load per metre (vs evenly spread payload)", "%"],
            ] as const
          ).map(([key, label, unit]) => (
            <label key={key} className="text-xs text-body">
              {label}
              <span className="mt-1 flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="decimal"
                  min={1}
                  value={Number.isFinite(draft[key]) ? draft[key] : ""}
                  onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.value === "" ? NaN : Number(e.target.value) }))}
                  className="w-full rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-sm text-fg focus:border-accent focus:outline-none"
                />
                <span className="text-muted">{unit}</span>
              </span>
            </label>
          ))}
          <div className="flex items-end gap-2 sm:col-span-2">
            <button type="submit" className="rounded-full bg-ink px-4 py-2 text-xs font-semibold text-white">
              Apply indicators
            </button>
            <button type="button" onClick={() => (setDraft(DEFAULT_INDICATORS), onIndicators(DEFAULT_INDICATORS))} className="rounded-full border border-line-strong px-4 py-2 text-xs font-semibold text-fg">
              Reset to defaults
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}
