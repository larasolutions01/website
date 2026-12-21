/**
 * ContainerIQ — one planning run: totals → packing → weight → status, warnings
 * and recommendations. The returned placement records are the single source of
 * truth for the 3D view, the top view, the tables, the CSV and the PDF report.
 */
import type { CargoItem } from "./cargo";
import { getPreset, internalCbm, largerPreset, CONTAINER_PRESETS, ISO_WIDTH_CM, kindOf, type ContainerKind, type ContainerPresetId, type ContainerSpec } from "./containers";
import { shipmentTotals, theoreticalUtilization } from "./cbm";
import { containerMm, packBest, stackRule, STRATEGIES, toMm, type Dims, type PackResult, type Stack, type StackRule, type StrategyId, type UnplacedReason } from "./packing";
import { analyzeWeight, DEFAULT_INDICATORS, ZONE_LABELS, type Indicators, type WeightAnalysis } from "./weight";
import { assumptionsFor, loadingRoutes, type LoadingRoute } from "./guide";

export type FitStatus = "fits" | "partial" | "does_not_fit" | "no_arrangement";
export const FIT_STATUS_TEXT: Record<FitStatus, string> = {
  fits: "Fits in preliminary loading plan",
  partial: "Partially fits",
  does_not_fit: "Does not fit under current constraints",
  no_arrangement: "No feasible arrangement found by current algorithm",
};

export interface PlanMessage {
  level: "warning" | "info";
  text: string;
}
export interface Recommendation {
  text: string;
  /** Optional one-click follow-up in the app: switch container (and/or change its out-of-gauge settings) and re-plan. */
  action?: { type: "switch_container"; preset: ContainerPresetId; label: string; overrides?: Partial<ContainerSpec> };
}

/** Cargo outside the container's standard envelope (open top / flat rack only). All values mm. */
export interface OogSummary {
  /** Highest point above the walls / end walls. */
  overHeight: number;
  /** Largest overhang beyond a deck edge (flat rack). */
  overhang: number;
  /** Largest extension beyond the standard 2.44 m container width, per side. */
  overWidth: number;
  items: { cargoIndex: number; name: string; units: number; overHeight: number; overhang: number; overWidth: number }[];
}

export interface PlanResult {
  presetId: ContainerPresetId;
  container: ContainerSpec;
  items: CargoItem[];
  internalCbm: number;
  totals: { units: number; cbm: number; weight: number };
  theoreticalUtilization: number;
  placedUnits: number;
  unplacedUnits: number;
  placedCbm: number;
  placedWeight: number;
  actualUtilization: number;
  remainingCbm: number;
  status: FitStatus;
  pack: PackResult;
  strategies: { id: StrategyId; label: string; placedUnits: number; placedCbm: number; usedLengthCm: number; chosen: boolean }[];
  stackRules: StackRule[];
  weight: WeightAnalysis;
  indicators: Indicators;
  /** Out-of-gauge cargo in this plan, or null. */
  oog: OogSummary | null;
  /** How each cargo type is loaded (by cargo index; null if none of it was placed). */
  routes: (LoadingRoute | null)[];
  warnings: PlanMessage[];
  recommendations: Recommendation[];
  generatedAt: string;
}

const kg = (n: number) => `${Math.round(n).toLocaleString("en-IN")} kg`;
const cm = (n: number) => `${Number(n.toFixed(1)).toLocaleString("en-IN")} cm`;
const cmMm = (mm: number) => cm(mm / 10);

const REASON_TEXT: Record<UnplacedReason, (name: string, n: number, c: ContainerSpec, item: CargoItem) => string> = {
  space: (name, n) => `${n} unit${n === 1 ? "" : "s"} of ${name} could not be placed using the current loading strategy.`,
  payload: (name, n, c) => `${n} unit${n === 1 ? "" : "s"} of ${name} ${n === 1 ? "was" : "were"} left out to stay within the ${kg(c.maxPayload)} maximum payload.`,
  too_tall: (name, _n, c, i) => {
    const kind = kindOf(c);
    if (kind === "dry") return `${name} (${cm(i.height)} tall) is taller than the container's internal height (${cm(c.height)}).`;
    const walls = kind === "flat_rack" ? "end walls" : "walls";
    return c.allowOverHeight
      ? `${name} (${cm(i.height)} tall) is taller than your over-height limit (${cm(c.maxCargoHeight ?? c.height)}).`
      : `${name} (${cm(i.height)} tall) is taller than the ${walls} (${cm(c.height)}). Allow over-height cargo to plan it as out of gauge.`;
  },
  door_height: (name, _n, c, i) => `${name} (${cm(i.height)} tall) is taller than the door opening (${cm(c.doorHeight)}), so it can't be loaded through the doors.`,
  too_long: (name, _n, c) => `${name} is longer than the container's ${kindOf(c) === "flat_rack" ? "length between the end walls" : "internal length"} (${cm(c.length)}).`,
  too_wide: (name, _n, c, i) => {
    if (kindOf(c) !== "flat_rack") return `${name} is wider than the internal width (${cm(c.width)})${i.rotate ? "" : " — and rotation is switched off for it"}.`;
    return c.allowOverWidth
      ? `${name} needs more overhang than your limit (${cm(c.maxOverhang ?? 0)} each side of the ${cm(c.width)} deck).`
      : `${name} is wider than the deck (${cm(c.width)}). Allow cargo wider than the deck to plan it with an overhang.`;
  },
  door_width: (name, _n, c, i) => `${name} is too wide to pass through the door opening (${cm(c.doorWidth)})${i.rotate ? "" : " — allowing rotation may help"}.`,
  opening: (name, _n, c) => `${name} is too wide for the door opening (${cm(c.doorWidth)}) and too big to lower through the roof opening (${cm(c.roofLength ?? c.length)} × ${cm(c.roofWidth ?? c.width)}).`,
  too_heavy: (name, _n, c, i) => `A single unit of ${name} (${kg(i.weight)}) is heavier than the maximum payload (${kg(c.maxPayload)}).`,
};

/** Out-of-gauge extents of the placed stacks (open top / flat rack). */
function outOfGauge(stacks: Stack[], d: Dims): OogSummary | null {
  if (d.kind === "dry") return null;
  const iso = toMm(ISO_WIDTH_CM);
  const isoLo = d.W / 2 - iso / 2;
  const isoHi = d.W / 2 + iso / 2;
  const byType = new Map<number, OogSummary["items"][number]>();
  for (const s of stacks) {
    const overHeight = Math.max(0, s.units * s.unitHeight - d.H);
    const overhang = Math.max(0, -s.y, s.y + s.ly - d.W);
    const overWidth = Math.max(0, isoLo - s.y, s.y + s.ly - isoHi);
    if (!overHeight && !overhang) continue;
    const e = byType.get(s.cargoIndex) ?? { cargoIndex: s.cargoIndex, name: s.name, units: 0, overHeight: 0, overhang: 0, overWidth: 0 };
    e.units += s.units;
    e.overHeight = Math.max(e.overHeight, overHeight);
    e.overhang = Math.max(e.overhang, overhang);
    e.overWidth = Math.max(e.overWidth, overWidth);
    byType.set(s.cargoIndex, e);
  }
  if (!byType.size) return null;
  const items = [...byType.values()].sort((a, b) => a.cargoIndex - b.cargoIndex);
  return {
    overHeight: Math.max(...items.map((i) => i.overHeight)),
    overhang: Math.max(...items.map((i) => i.overhang)),
    overWidth: Math.max(...items.map((i) => i.overWidth)),
    items,
  };
}

/** The open-top or flat-rack preset of the same length class (20 ft / 40 ft) as this container. */
const sameLength = (c: ContainerSpec, kind: Exclude<ContainerKind, "dry">) => {
  const forty = c.length > 900;
  return getPreset(kind === "open_top" ? (forty ? "40ot" : "20ot") : forty ? "40fr" : "20fr");
};

/** Smallest width an item can present across the container (rotation allowed or not). */
const minAcross = (i: CargoItem) => (i.rotate ? Math.min(i.length, i.width) : i.width);
const minAlong = (i: CargoItem) => (i.rotate ? Math.min(i.length, i.width) : i.length);

/** Suggest a better-suited container type, or out-of-gauge settings, for cargo that couldn't be loaded. */
function containerTypeSuggestions(presetId: ContainerPresetId, c: ContainerSpec, items: CargoItem[], pack: PackResult): Recommendation[] {
  const kind = kindOf(c);
  const recs: Recommendation[] = [];
  const of = (reasons: UnplacedReason[]) => pack.unplaced.filter((u) => reasons.includes(u.reason)).map((u) => items[u.cargoIndex]!);
  const tall = of(["too_tall", "door_height"]);
  const wide = of(["too_wide", "door_width", "opening"]);
  const long = of(["too_long"]);
  const maxH = (list: CargoItem[]) => Math.max(...list.map((i) => i.height));
  const maxW = (list: CargoItem[]) => Math.max(...list.map(minAcross));
  const names = (list: CargoItem[]) => [...new Set(list.map((i) => i.name))].join(", ");
  const heightOverrides = (h: number, base: ContainerSpec): Partial<ContainerSpec> =>
    h > base.height ? { allowOverHeight: true, maxCargoHeight: Math.max(base.maxCargoHeight ?? 0, Math.ceil(h)) } : {};

  // Too wide for a box (or for an open top's openings) → a flat rack can carry it with an overhang.
  if (wide.length && kind !== "flat_rack") {
    const fr = sameLength(c, "flat_rack");
    const fits = wide.filter((i) => minAlong(i) <= fr.spec.length);
    if (fits.length) {
      const need = Math.ceil((maxW(fits) - fr.spec.width) / 2);
      const overrides: Partial<ContainerSpec> = { ...(need > 0 ? { allowOverWidth: true, maxOverhang: Math.max(fr.spec.maxOverhang ?? 0, need) } : {}), ...heightOverrides(maxH(fits), fr.spec) };
      recs.push({
        text: `${names(fits)} ${fits.length === 1 ? "is" : "are"} too wide for this container. A Flat Rack has no side walls, so it can be loaded from the side${need > 0 ? ` and overhang the deck (about ${need} cm each side, out of gauge)` : ""}.`,
        action: { type: "switch_container", preset: fr.id, label: `Try ${fr.shortName}`, overrides },
      });
    }
  }
  // Too tall for a box's doors or roof → an open top (crane from above) or over-height settings.
  const tallOnly = tall.filter((i) => !wide.includes(i));
  if (tallOnly.length && kind === "dry") {
    const ot = sameLength(c, "open_top");
    const h = maxH(tallOnly);
    const overrides = heightOverrides(h, ot.spec);
    recs.push({
      text: `${names(tallOnly)} ${tallOnly.length === 1 ? "is" : "are"} too tall for this container. An Open Top can be loaded from above by crane${overrides.allowOverHeight ? `, with the cargo travelling as over-height (about ${Math.ceil(h - ot.spec.height)} cm above the walls, out of gauge)` : ""}.`,
      action: { type: "switch_container", preset: ot.id, label: `Try ${ot.shortName}`, overrides },
    });
  }
  // Open top / flat rack: one action that allows everything the cargo needs (height and, on a flat rack, overhang).
  const oogList = kind === "open_top" ? tall : kind === "flat_rack" ? [...new Set([...tall, ...wide])] : [];
  if (oogList.length) {
    const h = maxH(oogList);
    const hLimit = c.allowOverHeight ? (c.maxCargoHeight ?? c.height) : c.height;
    const needH = h > hLimit && h <= 600;
    const ov = kind === "flat_rack" ? Math.ceil((maxW(oogList) - c.width) / 2) : 0;
    const ovLimit = c.allowOverWidth ? (c.maxOverhang ?? 0) : 0;
    const needW = ov > ovLimit && ov <= 150;
    if (needH || needW) {
      const parts = [needH ? `cargo up to ${Math.ceil(h)} cm tall` : "", needW ? `up to ${ov} cm overhang on each side of the deck` : ""].filter(Boolean);
      recs.push({
        text: `Allow ${parts.join(" and ")} to plan ${names(oogList)} (out of gauge — needs carrier approval).`,
        action: {
          type: "switch_container",
          preset: presetId,
          label: needH && needW ? "Allow out-of-gauge" : needH ? (c.allowOverHeight ? "Raise height limit" : "Allow over-height") : c.allowOverWidth ? "Raise overhang limit" : "Allow overhang",
          overrides: { ...(needH ? heightOverrides(h, c) : {}), ...(needW ? { allowOverWidth: true, maxOverhang: Math.max(c.maxOverhang ?? 0, ov) } : {}) },
        },
      });
    }
  }
  // Too long for a 20 ft → the 40 ft of the same type.
  if (long.length) {
    const bigger = largerPreset(presetId);
    if (bigger && long.every((i) => minAlong(i) <= bigger.spec.length)) recs.push({ text: `${names(long)} would fit the length of a ${bigger.name.replace(" Container", "").replace(/ \(.*\)$/, "")}.`, action: { type: "switch_container", preset: bigger.id, label: `Try ${bigger.shortName}` } });
  }
  return recs;
}

export function planLoad({ presetId, container, items, indicators = DEFAULT_INDICATORS, now = new Date() }: { presetId: ContainerPresetId; container: ContainerSpec; items: CargoItem[]; indicators?: Indicators; now?: Date }): PlanResult {
  const kind = kindOf(container);
  const totals = shipmentTotals(items);
  const capacity = internalCbm(container);
  const { best, results } = packBest(items, container);
  const d = containerMm(container);
  const weight = analyzeWeight(best.stacks, d.L, d.W, indicators, container.maxPayload);
  const oog = outOfGauge(best.stacks, d);

  const placedCbm = best.placedVolumeMm3 / 1e9;
  const unplacedUnits = totals.units - best.placedUnits;
  const individuallyFeasible = best.unplaced.every((u) => u.reason === "space" || u.reason === "payload");
  const status: FitStatus =
    unplacedUnits === 0 ? "fits" : best.placedUnits > 0 ? "partial" : !individuallyFeasible || best.unplaced.every((u) => u.reason === "payload") ? "does_not_fit" : "no_arrangement";

  const stackRules = items.map((i) => stackRule(i, d));
  const warnings: PlanMessage[] = [];
  const recommendations: Recommendation[] = [];

  // Payload and fit
  if (totals.weight > container.maxPayload)
    warnings.push({ level: "warning", text: `Total cargo weight (${kg(totals.weight)}) exceeds the container's maximum payload (${kg(container.maxPayload)}). Units beyond the payload were not placed.` });
  if (unplacedUnits > 0) warnings.push({ level: "warning", text: `Incomplete loading: ${unplacedUnits.toLocaleString("en-IN")} of ${totals.units.toLocaleString("en-IN")} units could not be placed.` });
  for (const u of best.unplaced) {
    const item = items[u.cargoIndex]!;
    recommendations.push({ text: REASON_TEXT[u.reason](u.name, u.count, container, item) });
  }
  recommendations.push(...containerTypeSuggestions(presetId, container, items, best));

  const spaceLimited = best.unplaced.filter((u) => u.reason === "space");
  if (spaceLimited.length) {
    const bigger = largerPreset(presetId);
    if (bigger) recommendations.push({ text: `Consider testing a ${bigger.name.replace("Standard Dry Container", "container").replace("Container", "container")}.`, action: { type: "switch_container", preset: bigger.id, label: `Try ${bigger.shortName}` } });
    for (const u of spaceLimited) {
      const item = items[u.cargoIndex]!;
      if (!item.stackable && item.height * 2 <= container.height) recommendations.push({ text: `If its packaging allows, permitting stacking for ${item.name} could fit more units.` });
      if (!item.rotate && item.length !== item.width) recommendations.push({ text: `Allowing horizontal rotation for ${item.name} may improve the fit.` });
    }
    recommendations.push({ text: "A failed fit with this strategy isn't proof that no arrangement exists — a planner may find a different layout." });
  }
  // A smaller container might be enough
  if (unplacedUnits === 0 && (presetId === "40dv" || presetId === "40hc")) {
    const twenty = CONTAINER_PRESETS[0]!;
    if (totals.cbm <= internalCbm(twenty.spec) * 0.85 && totals.weight <= twenty.spec.maxPayload)
      recommendations.push({ text: `This shipment uses ${theoreticalUtilization(totals.cbm, container).toFixed(0)}% of the container volume — test whether a 20 ft container is enough.`, action: { type: "switch_container", preset: "20dv", label: "Try 20 ft" } });
  }

  // Out of gauge (open top / flat rack)
  if (oog) {
    const parts = [
      oog.overHeight > 0 ? `up to ${cmMm(oog.overHeight)} above the ${kind === "flat_rack" ? "end walls" : "walls"}` : "",
      oog.overWidth > 0 ? `up to ${cmMm(oog.overWidth)} beyond the standard 2.44 m width on each side` : "",
    ].filter(Boolean);
    if (parts.length)
      warnings.push({
        level: "warning",
        text: `Out-of-gauge cargo: ${parts.join(" and ")}. Book it as out of gauge — it needs carrier approval and special stowage, and usually costs extra; road and rail legs may need permits.${kind === "open_top" && oog.overHeight > 0 ? " The tarpaulin can't be closed over over-height cargo." : ""}`,
      });
    if (oog.overhang > 0 && oog.overWidth === 0)
      warnings.push({ level: "info", text: `Cargo overhangs the deck edges by up to ${cmMm(oog.overhang)} on each side but stays within the standard 2.44 m container width.` });
  }

  // Stacking limits (informational)
  stackRules.forEach((r, i) => {
    const item = items[i]!;
    if (!item.quantity) return;
    if (item.stackable && r.limitedBy === "top_load") warnings.push({ level: "info", text: `${item.name} stacks were limited to ${r.perStack} layer${r.perStack === 1 ? "" : "s"} by its maximum top load (${kg(item.maxTopLoad)}).` });
    if (item.stackable && r.limitedBy === "height") warnings.push({ level: "info", text: `${item.name} stacks were limited to ${r.perStack} layer${r.perStack === 1 ? "" : "s"} by the container's ${kind === "flat_rack" ? "end-wall" : "internal"} height.` });
  });

  // Weight distribution (planning indicators — configurable, not safety limits)
  if (weight.flags.zone) {
    const z = weight.zones.find((x) => x.id === weight.flags.zone)!;
    warnings.push({ level: "warning", text: `${z.pct.toFixed(0)}% of the placed weight sits in the ${ZONE_LABELS[z.id].toLowerCase()} third of the container (planning indicator: ${indicators.zoneSharePct}%).` });
    recommendations.push({ text: `The cargo weight is concentrated toward the ${z.id === "rear" ? (kind === "flat_rack" ? "rear end" : "door end") : z.id === "front" ? (kind === "flat_rack" ? "front end" : "front wall") : "middle"}. Consider spreading heavier items more evenly along the length.` });
  }
  if (weight.flags.lateral) {
    warnings.push({ level: "warning", text: `The ${weight.flags.lateral} side carries ${Math.max(weight.sides.leftPct, weight.sides.rightPct).toFixed(0)}% of the placed weight (planning indicator: more than ${indicators.lateralImbalancePct} points difference).` });
    recommendations.push({ text: `More weight sits on the ${weight.flags.lateral} side. Consider balancing heavier items across the width.` });
  }
  if (weight.flags.footprint) {
    const top = weight.heavyFootprints[0]!;
    warnings.push({ level: "warning", text: `${weight.heavyFootprints.length} stack${weight.heavyFootprints.length === 1 ? "" : "s"} press more than ${indicators.footprintLoadKgPerM2.toLocaleString("en-IN")} kg/m² on the floor (highest: ${top.name}, ${Math.round(top.kgPerM2).toLocaleString("en-IN")} kg/m²). Check floor-loading limits and load spreading.` });
  }
  if (weight.flags.lineLoad) {
    const l = weight.lineLoad;
    warnings.push({
      level: "warning",
      text: `Concentrated load: up to ${kg(l.peakKgPerM)} per metre of length (${(l.from / 1000).toFixed(2)}–${(l.to / 1000).toFixed(2)} m from the front), above ${indicators.lineLoadPct}% of the payload spread evenly (${kg(l.evenKgPerM ?? 0)} per metre). The full payload only applies when the load is spread evenly.`,
    });
    recommendations.push({ text: `Spread the heaviest items over more length (for example with timber bedding) and check the ${kind === "flat_rack" ? "flat rack's" : "container's"} concentrated-load limits with the carrier or manufacturer.` });
  }
  if (best.placedUnits > 0) recommendations.push({ text: kind === "dry" ? "Verify container payload and floor-loading limits before shipment." : "Verify payload, concentrated-load and lashing limits for your actual container before shipment." });

  return {
    presetId,
    container,
    items,
    internalCbm: capacity,
    totals,
    theoreticalUtilization: theoreticalUtilization(totals.cbm, container),
    placedUnits: best.placedUnits,
    unplacedUnits,
    placedCbm,
    placedWeight: best.placedWeight,
    actualUtilization: capacity > 0 ? (placedCbm / capacity) * 100 : 0,
    remainingCbm: Math.max(0, capacity - placedCbm),
    status,
    pack: best,
    strategies: results.map((r) => ({
      id: r.strategy,
      label: STRATEGIES.find((s) => s.id === r.strategy)!.label,
      placedUnits: r.placedUnits,
      placedCbm: r.placedVolumeMm3 / 1e9,
      usedLengthCm: r.usedLength / 10,
      chosen: r === best,
    })),
    stackRules,
    weight,
    indicators,
    oog,
    routes: loadingRoutes(items, best.stacks, d),
    warnings,
    recommendations,
    generatedAt: now.toISOString(),
  };
}

/** Assumptions for a dry container (see `assumptionsFor` for other types). */
export const ASSUMPTIONS = assumptionsFor({ kind: "dry" });
export { assumptionsFor };

export const DISCLAIMER = "Preliminary planning estimate — not a certified loading or cargo-securing plan.";

export { getPreset };
