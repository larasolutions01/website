/**
 * ContainerIQ — preliminary weight distribution of the planned layout.
 *
 *  Centre of mass = Σ(item weight × item centre position) / Σ(item weight)
 *  Zones: the container length is split into three equal thirds (front, middle,
 *  rear/door end). A stack spanning two zones is shared between them in
 *  proportion to the length it covers in each (uniform density assumed).
 *  Left/right uses the same proportional split across the centreline.
 *  Load per metre of length: at each point along the container, the sum of
 *  (stack weight ÷ stack length) over the stacks covering it. The peak is
 *  compared with the container's payload spread evenly over its length
 *  (payload ÷ length) — the full payload is only allowed when the load is
 *  spread evenly, so a higher local value points to a concentrated load that
 *  needs spreading (e.g. timber bedding) and a check of the equipment limits.
 *
 * The "planning indicators" are configurable prompts to look closer, NOT
 * certified limits. Nothing here verifies axle loads, floor ratings, structural
 * capacity, securing, stability or CTU Code compliance.
 */
import type { Stack } from "./packing";

export interface Indicators {
  /** Flag when one third of the length carries more than this % of the placed weight. */
  zoneSharePct: number;
  /** Flag when |left − right| exceeds this % of the placed weight. */
  lateralImbalancePct: number;
  /** Flag stacks pressing more than this on their footprint, kg per m². */
  footprintLoadKgPerM2: number;
  /** Flag a load per metre of length above this % of the evenly spread payload (payload ÷ length). */
  lineLoadPct: number;
}

export const DEFAULT_INDICATORS: Indicators = { zoneSharePct: 50, lateralImbalancePct: 20, footprintLoadKgPerM2: 3000, lineLoadPct: 100 };

export type ZoneId = "front" | "middle" | "rear";
export const ZONE_LABELS: Record<ZoneId, string> = { front: "Front", middle: "Middle", rear: "Rear / door end" };

export interface WeightAnalysis {
  totalKg: number;
  /** Centre of mass in mm (null when nothing is placed). */
  com: { x: number; y: number; z: number } | null;
  /** Centre of mass along the length, % of the length from the front wall. */
  comLengthPct: number | null;
  /** Lateral offset of the centre of mass from the centreline, mm (positive = towards the left wall). */
  comLateralOffset: number | null;
  zones: { id: ZoneId; label: string; kg: number; pct: number }[];
  sides: { leftKg: number; rightKg: number; leftPct: number; rightPct: number };
  /** Stacks above the footprint-load indicator. */
  heavyFootprints: { stackId: number; name: string; kgPerM2: number }[];
  /** Peak load per metre of length (kg/m), where it occurs (mm from the front), and the evenly spread payload (kg/m). */
  lineLoad: { peakKgPerM: number; from: number; to: number; evenKgPerM: number | null };
  flags: { zone: ZoneId | null; lateral: "left" | "right" | null; footprint: boolean; lineLoad: boolean };
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

export function analyzeWeight(stacks: Stack[], containerLength: number, containerWidth: number, indicators: Indicators = DEFAULT_INDICATORS, maxPayload?: number): WeightAnalysis {
  const third = containerLength / 3;
  const bounds: [ZoneId, number, number][] = [
    ["front", 0, third],
    ["middle", third, 2 * third],
    ["rear", 2 * third, containerLength],
  ];
  const zoneKg: Record<ZoneId, number> = { front: 0, middle: 0, rear: 0 };
  let total = 0;
  let mx = 0;
  let my = 0;
  let mz = 0;
  let left = 0;
  const half = containerWidth / 2;
  const heavy: WeightAnalysis["heavyFootprints"] = [];
  const events: [number, number][] = [];

  for (const s of stacks) {
    const kg = s.units * s.unitWeight;
    if (kg <= 0) continue;
    total += kg;
    mx += kg * (s.x + s.lx / 2);
    my += kg * (s.y + s.ly / 2);
    mz += kg * ((s.units * s.unitHeight) / 2);
    for (const [id, a, b] of bounds) zoneKg[id] += (kg * overlap(s.x, s.x + s.lx, a, b)) / s.lx;
    // Left of the centreline (an over-width unit may extend past the deck edge).
    left += (kg * overlap(s.y, s.y + s.ly, half, Infinity)) / s.ly;
    const perM = kg / (s.lx / 1000);
    events.push([s.x, perM], [s.x + s.lx, -perM]);
    const areaM2 = (s.lx / 1000) * (s.ly / 1000);
    const kgPerM2 = kg / areaM2;
    if (kgPerM2 > indicators.footprintLoadKgPerM2) heavy.push({ stackId: s.id, name: s.name, kgPerM2 });
  }

  const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0);
  const zones = bounds.map(([id]) => ({ id, label: ZONE_LABELS[id], kg: zoneKg[id], pct: pct(zoneKg[id]) }));
  const right = total - left;
  const top = [...zones].sort((a, b) => b.pct - a.pct)[0]!;
  const imbalance = pct(Math.abs(left - right));

  // Sweep along the length for the peak load per metre (ends before starts at the same point).
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  const line = { peakKgPerM: 0, from: 0, to: 0, evenKgPerM: maxPayload && containerLength > 0 ? maxPayload / (containerLength / 1000) : null };
  events.forEach(([x, delta], i) => {
    cur += delta;
    const next = events[i + 1]?.[0];
    if (next !== undefined && next > x && cur > line.peakKgPerM + 1e-9) Object.assign(line, { peakKgPerM: cur, from: x, to: next });
  });

  const com = total > 0 ? { x: mx / total, y: my / total, z: mz / total } : null;
  return {
    totalKg: total,
    com,
    comLengthPct: com ? (com.x / containerLength) * 100 : null,
    comLateralOffset: com ? com.y - half : null,
    zones,
    sides: { leftKg: left, rightKg: right, leftPct: pct(left), rightPct: pct(right) },
    heavyFootprints: heavy.sort((a, b) => b.kgPerM2 - a.kgPerM2),
    lineLoad: line,
    flags: {
      zone: total > 0 && top.pct > indicators.zoneSharePct ? top.id : null,
      lateral: total > 0 && imbalance > indicators.lateralImbalancePct ? (left > right ? "left" : "right") : null,
      footprint: heavy.length > 0,
      lineLoad: total > 0 && line.evenKgPerM !== null && line.peakKgPerM > (line.evenKgPerM * indicators.lineLoadPct) / 100,
    },
  };
}
