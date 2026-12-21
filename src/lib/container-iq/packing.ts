/**
 * ContainerIQ — deterministic container packing (no randomness, no AI).
 *
 * Model
 *  - Coordinates in whole millimetres (exact fits, no floating-point drift).
 *    x: from the front wall (x = 0) towards the doors (x = length)
 *    y: from the right-hand wall (seen from the doors, y = 0) to the left wall
 *    z: from the floor up
 *  - Cargo stays upright. It may be turned 90° on the floor only if the user allows it.
 *  - Stacking is off unless the user allows it for a cargo type. A stack only ever holds
 *    identical units of ONE cargo type, sitting exactly on top of each other — so there are
 *    no overhangs, no floating cargo and no mixing of different cargo. Stack height is
 *    limited by the user's maximum layers, the internal height and the top-load limit
 *    (units resting on the bottom unit: (n − 1) × unit weight ≤ max top load).
 *  - Each stack is a rectangle on the floor; stacks are placed with a MaxRects heuristic
 *    (free-space rectangles, split and pruned after every placement).
 *  - Loading openings depend on the container type:
 *      dry box   — a unit must pass through the door: height ≤ door height and its width
 *                  across the container ≤ door width;
 *      open top  — through the doors (header swung out, so height is not limited by the door)
 *                  OR lowered by crane through the roof opening (footprint ≤ roof opening);
 *      flat rack — loaded from the sides or above, so there is no opening limit.
 *  - Out of gauge (only when the user allows it): on open tops and flat racks a single unit
 *    may be taller than the walls, up to the user's height limit; on flat racks a unit wider
 *    than the deck is centred across it with equal overhang on both sides (it then occupies
 *    the full deck width along its length). Stacks never rise above the walls.
 *  - Units are not placed beyond the container's maximum payload.
 *
 * Several strategies are tried and the best result is kept (see `scoreOf`). A strategy
 * failing to place everything is NOT proof that no arrangement exists.
 */
import type { CargoItem } from "./cargo";
import { kindOf, type ContainerKind, type ContainerSpec } from "./containers";

export const toMm = (cm: number) => Math.round(cm * 10);
export const mmToCm = (mm: number) => mm / 10;

export interface Placement {
  uid: string;
  cargoId: string;
  /** Position of the cargo type in the input list (used for colours and legends). */
  cargoIndex: number;
  name: string;
  /** 1-based unit number within its cargo type. */
  unit: number;
  stackId: number;
  /** 1-based loading order. */
  sequence: number;
  x: number;
  y: number;
  z: number;
  lx: number;
  ly: number;
  lz: number;
  rotated: boolean;
  /** 1-based layer (1 = on the floor). */
  layer: number;
  weight: number;
}

export interface Stack {
  id: number;
  cargoId: string;
  cargoIndex: number;
  name: string;
  x: number;
  y: number;
  lx: number;
  ly: number;
  units: number;
  unitHeight: number;
  unitWeight: number;
  rotated: boolean;
  firstSequence: number;
}

export type UnplacedReason = "too_tall" | "door_height" | "too_long" | "too_wide" | "door_width" | "opening" | "too_heavy" | "payload" | "space";

export interface Unplaced {
  cargoId: string;
  cargoIndex: number;
  name: string;
  count: number;
  reason: UnplacedReason;
}

export interface StackRule {
  cargoId: string;
  perStack: number;
  limitedBy: "not_stackable" | "layers" | "height" | "top_load";
}

export type StrategyId = "footprint-front" | "longest-side" | "grouped-front" | "tallest-area";

export const STRATEGIES: { id: StrategyId; label: string }[] = [
  { id: "footprint-front", label: "Largest footprint first, filled from the front wall" },
  { id: "longest-side", label: "Longest side first, best short-side fit" },
  { id: "grouped-front", label: "Grouped by cargo type, filled from the front wall" },
  { id: "tallest-area", label: "Tallest stacks first, best area fit" },
];

export interface PackResult {
  strategy: StrategyId;
  placements: Placement[];
  stacks: Stack[];
  unplaced: Unplaced[];
  /** Length of container used from the front wall, mm. */
  usedLength: number;
  placedUnits: number;
  placedVolumeMm3: number;
  placedWeight: number;
}

interface Orientation {
  lx: number;
  ly: number;
  rotated: boolean;
  /** Width of deck it occupies (= ly, or the full deck width for an over-width unit). */
  fy: number;
  /** Wider than the deck: centred, overhanging both edges. */
  over: boolean;
}

interface Rect {
  x: number;
  y: number;
  lx: number;
  ly: number;
}

interface Column {
  cargoIndex: number;
  index: number;
  units: number;
  options: Orientation[];
  unitHeight: number;
  unitWeight: number;
}

export interface Dims {
  kind: ContainerKind;
  L: number;
  W: number;
  /** In-gauge height (walls / end walls). */
  H: number;
  doorW: number;
  doorH: number;
  roofL: number;
  roofW: number;
  payload: number;
  /** Tallest unit allowed (H, or the over-height limit). */
  maxH: number;
  /** Overhang allowed beyond each deck edge (flat rack over-width), mm. */
  overhang: number;
}

export function containerMm(c: ContainerSpec): Dims {
  const kind = kindOf(c);
  const H = toMm(c.height);
  return {
    kind,
    L: toMm(c.length),
    W: toMm(c.width),
    H,
    doorW: toMm(c.doorWidth),
    doorH: toMm(c.doorHeight),
    roofL: toMm(c.roofLength ?? c.length),
    roofW: toMm(c.roofWidth ?? c.width),
    payload: c.maxPayload,
    maxH: kind !== "dry" && c.allowOverHeight && c.maxCargoHeight ? Math.max(H, toMm(c.maxCargoHeight)) : H,
    overhang: kind === "flat_rack" && c.allowOverWidth && c.maxOverhang ? toMm(c.maxOverhang) : 0,
  };
}

/** Whether a footprint can be lowered through an open top's roof opening as placed. */
export const fitsRoof = (o: { lx: number; ly: number }, d: Dims) => o.lx <= d.roofL && o.ly <= d.roofW;

/** Floor orientations of a cargo type that fit the container and its loading openings, or why none do. */
export function feasibleOrientations(item: CargoItem, d: Dims): { options: Orientation[]; reason?: UnplacedReason } {
  const L = toMm(item.length);
  const W = toMm(item.width);
  const H = toMm(item.height);
  if (H > d.maxH) return { options: [], reason: "too_tall" };
  if (d.kind === "dry" && H > d.doorH) return { options: [], reason: "door_height" };
  const all = [{ lx: L, ly: W, rotated: false }];
  if (item.rotate && L !== W) all.push({ lx: W, ly: L, rotated: true });
  let options: Orientation[] = all.filter((o) => o.lx <= d.L && o.ly <= d.W).map((o) => ({ ...o, fy: o.ly, over: false }));
  // Flat rack over-width: only when it can't sit within the deck in any allowed orientation.
  if (!options.length && d.overhang > 0) options = all.filter((o) => o.lx <= d.L && o.ly <= d.W + 2 * d.overhang).map((o) => ({ ...o, fy: d.W, over: true }));
  if (!options.length) {
    // Too wide in every allowed orientation → "too wide"; otherwise it fits the width but is too long.
    const fitsWidth = all.some((o) => o.ly <= d.W + 2 * d.overhang);
    return { options: [], reason: fitsWidth ? "too_long" : "too_wide" };
  }
  if (d.kind === "dry") {
    options = options.filter((o) => o.ly <= d.doorW);
    if (!options.length) return { options: [], reason: "door_width" };
  } else if (d.kind === "open_top") {
    options = options.filter((o) => o.ly <= d.doorW || fitsRoof(o, d));
    if (!options.length) return { options: [], reason: "opening" };
  }
  if (item.weight > d.payload) return { options: [], reason: "too_heavy" };
  return { options };
}

/** How many units of this cargo type may share one stack, and what limits it. */
export function stackRule(item: CargoItem, d: Dims): StackRule {
  if (!item.stackable) return { cargoId: item.id, perStack: 1, limitedBy: "not_stackable" };
  const H = toMm(item.height);
  const byHeight = Math.max(1, Math.floor(d.H / H));
  const byLayers = Math.max(1, Math.floor(item.maxLayers));
  const byTopLoad = item.maxTopLoad > 0 ? Math.floor(item.maxTopLoad / item.weight + 1e-9) + 1 : Infinity;
  const perStack = Math.max(1, Math.min(byHeight, byLayers, byTopLoad));
  const limitedBy = perStack === byTopLoad && byTopLoad < Math.min(byHeight, byLayers) ? "top_load" : perStack === byHeight && byHeight < byLayers ? "height" : "layers";
  return { cargoId: item.id, perStack, limitedBy };
}

/** MaxRects free-space tracker for the container floor. */
class FloorSpace {
  free: Rect[];
  constructor(L: number, W: number) {
    this.free = [{ x: 0, y: 0, lx: L, ly: W }];
  }

  find(options: Orientation[], heuristic: "front" | "bssf" | "baf") {
    let best: { x: number; y: number; o: Orientation; s1: number; s2: number } | null = null;
    for (const f of this.free) {
      for (const o of options) {
        if (o.lx > f.lx || o.fy > f.ly) continue;
        let s1: number;
        let s2: number;
        if (heuristic === "front") {
          s1 = f.x + o.lx; // keep cargo as close to the front wall as possible
          s2 = f.y;
        } else if (heuristic === "bssf") {
          s1 = Math.min(f.lx - o.lx, f.ly - o.fy);
          s2 = Math.max(f.lx - o.lx, f.ly - o.fy);
        } else {
          s1 = f.lx * f.ly - o.lx * o.fy;
          s2 = Math.min(f.lx - o.lx, f.ly - o.fy);
        }
        if (!best || s1 < best.s1 || (s1 === best.s1 && (s2 < best.s2 || (s2 === best.s2 && (f.x < best.x || (f.x === best.x && f.y < best.y)))))) {
          best = { x: f.x, y: f.y, o, s1, s2 };
        }
      }
    }
    return best;
  }

  place(r: Rect) {
    const next: Rect[] = [];
    for (const f of this.free) {
      const overlaps = r.x < f.x + f.lx && r.x + r.lx > f.x && r.y < f.y + f.ly && r.y + r.ly > f.y;
      if (!overlaps) {
        next.push(f);
        continue;
      }
      if (r.x > f.x) next.push({ x: f.x, y: f.y, lx: r.x - f.x, ly: f.ly });
      if (r.x + r.lx < f.x + f.lx) next.push({ x: r.x + r.lx, y: f.y, lx: f.x + f.lx - (r.x + r.lx), ly: f.ly });
      if (r.y > f.y) next.push({ x: f.x, y: f.y, lx: f.lx, ly: r.y - f.y });
      if (r.y + r.ly < f.y + f.ly) next.push({ x: f.x, y: r.y + r.ly, lx: f.lx, ly: f.y + f.ly - (r.y + r.ly) });
    }
    // Prune rectangles fully contained in another (keep the first of identical ones).
    this.free = next.filter((a, i) => !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.lx <= b.x + b.lx && a.y + a.ly <= b.y + b.ly && (j < i || a.lx !== b.lx || a.ly !== b.ly || a.x !== b.x || a.y !== b.y)));
  }
}

const footprint = (c: Column) => c.options[0]!.lx * c.options[0]!.ly;
const longest = (c: Column) => Math.max(c.options[0]!.lx, c.options[0]!.ly);
const tieBreak = (a: Column, b: Column) => a.cargoIndex - b.cargoIndex || a.index - b.index;

const ORDER: Record<StrategyId, { sort: (a: Column, b: Column) => number; heuristic: "front" | "bssf" | "baf" }> = {
  "footprint-front": { sort: (a, b) => footprint(b) - footprint(a) || b.unitHeight * b.units - a.unitHeight * a.units || tieBreak(a, b), heuristic: "front" },
  "longest-side": { sort: (a, b) => longest(b) - longest(a) || footprint(b) - footprint(a) || tieBreak(a, b), heuristic: "bssf" },
  "grouped-front": { sort: (a, b) => a.cargoIndex - b.cargoIndex || b.units - a.units || a.index - b.index, heuristic: "front" },
  "tallest-area": { sort: (a, b) => b.unitHeight * b.units - a.unitHeight * a.units || footprint(b) - footprint(a) || tieBreak(a, b), heuristic: "baf" },
};

/** Pack with one strategy. */
export function packWith(strategy: StrategyId, items: CargoItem[], container: ContainerSpec): PackResult {
  const d = containerMm(container);
  const unplacedMap = new Map<string, Unplaced>();
  const addUnplaced = (ci: number, count: number, reason: UnplacedReason) => {
    if (count <= 0) return;
    const item = items[ci]!;
    const key = `${ci}:${reason}`;
    const u = unplacedMap.get(key) ?? { cargoId: item.id, cargoIndex: ci, name: item.name, count: 0, reason };
    u.count += count;
    unplacedMap.set(key, u);
  };

  const columns: Column[] = [];
  items.forEach((item, ci) => {
    const { options, reason } = feasibleOrientations(item, d);
    if (!options.length) {
      addUnplaced(ci, item.quantity, reason!);
      return;
    }
    const { perStack } = stackRule(item, d);
    let remaining = item.quantity;
    let index = 0;
    while (remaining > 0) {
      const n = Math.min(perStack, remaining);
      columns.push({ cargoIndex: ci, index: index++, units: n, options, unitHeight: toMm(item.height), unitWeight: item.weight });
      remaining -= n;
    }
  });

  const { sort, heuristic } = ORDER[strategy];
  columns.sort(sort);

  const floor = new FloorSpace(d.L, d.W);
  const stacks: Stack[] = [];
  const placements: Placement[] = [];
  const unitCounter = new Map<number, number>();
  let sequence = 0;
  let placedWeight = 0;
  let placedVolumeMm3 = 0;
  let usedLength = 0;

  for (const col of columns) {
    // Payload first: once it's used up, remaining cargo is reported as over-payload, not as "no space".
    const allowedByPayload = Math.floor((d.payload - placedWeight) / col.unitWeight + 1e-9);
    const units = Math.min(col.units, Math.max(0, allowedByPayload));
    if (units <= 0) {
      addUnplaced(col.cargoIndex, col.units, "payload");
      continue;
    }
    const spot = floor.find(col.options, heuristic);
    if (!spot) {
      addUnplaced(col.cargoIndex, col.units, "space");
      continue;
    }
    addUnplaced(col.cargoIndex, col.units - units, "payload");

    const item = items[col.cargoIndex]!;
    floor.place({ x: spot.x, y: spot.y, lx: spot.o.lx, ly: spot.o.fy });
    // An over-width unit is centred across the deck (equal overhang; y is negative).
    const rect = { x: spot.x, y: spot.o.over ? Math.floor((d.W - spot.o.ly) / 2) : spot.y, lx: spot.o.lx, ly: spot.o.ly };
    const stack: Stack = {
      id: stacks.length + 1,
      cargoId: item.id,
      cargoIndex: col.cargoIndex,
      name: item.name,
      ...rect,
      units,
      unitHeight: col.unitHeight,
      unitWeight: col.unitWeight,
      rotated: spot.o.rotated,
      firstSequence: sequence + 1,
    };
    stacks.push(stack);
    for (let layer = 0; layer < units; layer++) {
      const n = (unitCounter.get(col.cargoIndex) ?? 0) + 1;
      unitCounter.set(col.cargoIndex, n);
      placements.push({
        uid: `${item.id}-${n}`,
        cargoId: item.id,
        cargoIndex: col.cargoIndex,
        name: item.name,
        unit: n,
        stackId: stack.id,
        sequence: ++sequence,
        x: rect.x,
        y: rect.y,
        z: layer * col.unitHeight,
        lx: rect.lx,
        ly: rect.ly,
        lz: col.unitHeight,
        rotated: spot.o.rotated,
        layer: layer + 1,
        weight: col.unitWeight,
      });
    }
    placedWeight += units * col.unitWeight;
    placedVolumeMm3 += units * rect.lx * rect.ly * col.unitHeight;
    usedLength = Math.max(usedLength, rect.x + rect.lx);
  }

  return {
    strategy,
    placements,
    stacks,
    unplaced: [...unplacedMap.values()].sort((a, b) => a.cargoIndex - b.cargoIndex || a.reason.localeCompare(b.reason)),
    usedLength,
    placedUnits: placements.length,
    placedVolumeMm3,
    placedWeight,
  };
}

/**
 * Strategy score (higher is better), compared in order:
 *  1. more cargo volume placed, 2. more units placed,
 *  3. shorter used length (cargo kept towards the front, clear space at the doors),
 *  4. earlier strategy in the list.
 */
export function compareResults(a: PackResult, b: PackResult) {
  return b.placedVolumeMm3 - a.placedVolumeMm3 || b.placedUnits - a.placedUnits || a.usedLength - b.usedLength;
}

/** Try every strategy and keep the best (deterministic). */
export function packBest(items: CargoItem[], container: ContainerSpec) {
  const results = STRATEGIES.map((s) => packWith(s.id, items, container));
  const best = [...results].sort((a, b) => compareResults(a, b) || STRATEGIES.findIndex((s) => s.id === a.strategy) - STRATEGIES.findIndex((s) => s.id === b.strategy))[0]!;
  return { best, results };
}

/** True when two placed units overlap in 3D (touching faces do not count). */
export const overlaps = (a: Placement, b: Placement) =>
  a.x < b.x + b.lx && b.x < a.x + a.lx && a.y < b.y + b.ly && b.y < a.y + a.ly && a.z < b.z + b.lz && b.z < a.z + a.lz;
