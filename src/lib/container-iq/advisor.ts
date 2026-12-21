/**
 * ContainerIQ — container mix advisor. Deterministic: no AI, no invented prices.
 *
 *  1. Cargo that fits one of the ticked closed (dry) containers is "standard". Anything
 *     else goes to an Open Top (over-height if needed) or a Flat Rack (overhang and/or
 *     over-height), with the out-of-gauge settings it needs. Cargo that fits nothing is
 *     reported, never dropped silently.
 *  2. For each ticked type, the packing engine fills containers one after another until
 *     everything is in (all 40 ft HC, all 40 ft, all 20 ft). These always give an answer,
 *     and the first container's fill shows how much one container of that type can
 *     really take of this cargo.
 *  3. Every mix of the ticked types that could hold the cargo (by that achievable fill,
 *     by payload, and with a container for every item) is ranked — by the user's own
 *     freight rates when every ticked type has one, otherwise by TEU, then the fewest
 *     containers, then fewer high cubes. Mixes are tried cheapest first, filling the
 *     biggest container first; the first mixes that carry everything become the options.
 *  4. Every container of an option gets a full loading plan (planLoad), exactly like a
 *     single-container plan.
 *
 * Like the packer, this is a heuristic search: a mix it can't fill isn't proof that no
 * arrangement exists, and the search stops at a time budget on very large shipments.
 */
import type { CargoItem } from "./cargo";
import { cbmPerItem } from "./cbm";
import { getPreset, internalCbm, kindOf, presetsOfKind, type ContainerPresetId, type ContainerSpec } from "./containers";
import { containerMm, feasibleOrientations, packBest, type UnplacedReason } from "./packing";
import { planLoad, type PlanResult } from "./plan";
import { DEFAULT_INDICATORS, type Indicators } from "./weight";

export type DryTypeId = "20dv" | "40dv" | "40hc";
export type FleetPresetId = Exclude<ContainerPresetId, "custom">;

/** Closed containers the advisor mixes, biggest first (the order containers are filled in). */
export const DRY_TYPES: DryTypeId[] = ["40hc", "40dv", "20dv"];
/** Twenty-foot equivalent units: a 20 ft container is 1 TEU, a 40 ft (standard or high cube) is 2. */
export const TEU_OF: Record<FleetPresetId, number> = { "20dv": 1, "40dv": 2, "40hc": 2, "20ot": 1, "40ot": 2, "20fr": 1, "40fr": 2 };

export const ADVISOR_LIMITS = {
  /** Most containers in one option. */
  maxContainers: 60,
  /** Mixes tried (each one is filled with the packing engine). */
  maxEvaluations: 2000,
  /** Mixes that fit to collect before choosing the options. */
  collect: 8,
  /** Stop searching after this long and return what was found. */
  timeBudgetMs: 2500,
  /** Options returned (the recommendation plus alternatives). */
  options: 3,
  /** Planning limits for out-of-gauge cargo, cm. */
  maxOogHeight: 600,
  maxOverhang: 150,
} as const;

export interface AdviceSettings {
  /** Closed container types to consider (at least one). */
  types: DryTypeId[];
  /** The user's own freight rates per container (optional; any currency). */
  rates?: Partial<Record<FleetPresetId, number>>;
  /** Currency label for the rates, used in the explanations (e.g. "USD"). */
  currency?: string;
  /** Optional maximum cargo weight per container (road, rail or carrier limits), kg. */
  payloadCap?: number;
}

export interface FleetContainer {
  presetId: FleetPresetId;
  spec: ContainerSpec;
  /** Full loading plan. Its cargo list is the whole shipment with this container's quantities (0 = not in this container). */
  plan: PlanResult;
  /** Carries cargo that doesn't fit a closed container (open top / flat rack). */
  special: boolean;
}

export interface FleetOption {
  id: string;
  /** "1 × 40 ft HC + 1 × 20 ft". */
  label: string;
  /** Why it's offered: the recommendation, the fewest containers, a single container type, or another mix that fits. */
  tag: "recommended" | "fewest" | "single" | "alternative";
  counts: { presetId: FleetPresetId; count: number }[];
  containers: FleetContainer[];
  containerCount: number;
  teu: number;
  /** Total at the user's rates, or null when a rate is missing for a container type in this option. */
  cost: number | null;
  units: number;
  cargoCbm: number;
  capacityCbm: number;
  /** Cargo volume / total internal volume, %. */
  utilization: number;
  weight: number;
  payload: number;
  /** Plain-language reasons (recommendation) or the comparison with the recommendation (alternatives). */
  reasons: string[];
}

export interface SpecialCargo {
  cargoIndex: number;
  name: string;
  units: number;
  presetId: FleetPresetId;
  /** Why it can't go in a closed container. */
  why: string;
  /** Height above the walls / end walls, cm (0 if none). */
  overHeight: number;
  /** Overhang beyond each deck edge, cm (0 if none). */
  overhang: number;
}

export interface UnplaceableCargo {
  cargoIndex: number;
  name: string;
  units: number;
  reason: string;
}

export interface AdviceResult {
  items: CargoItem[];
  settings: AdviceSettings;
  options: FleetOption[];
  /** How the closed containers were ranked. */
  costBasis: "rates" | "space";
  special: SpecialCargo[];
  unplaceable: UnplaceableCargo[];
  notes: string[];
  /** False when the search stopped at its time or evaluation budget. */
  complete: boolean;
  /** Mixes tried. */
  evaluated: number;
  generatedAt: string;
}

const kg = (n: number) => `${Math.round(n).toLocaleString("en-IN")} kg`;
const m3 = (n: number) => `${n.toLocaleString("en-IN", { maximumFractionDigits: n < 10 ? 1 : 0 })} m³`;
const int = (n: number) => Math.round(n).toLocaleString("en-IN");
const plural = (n: number, one: string, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;
const shortName = (id: FleetPresetId) => getPreset(id).shortName;
const validRate = (v: number | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
/** Money in the user's currency, e.g. "USD 2,450". */
export const money = (n: number, currency = "") => `${currency ? `${currency} ` : ""}${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Lexicographic comparison of ranking keys (lower is better). */
function cmpKey(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (Math.abs(d) > 1e-9) return d;
  }
  return 0;
}

/** Label for a list of container counts, in the given order. */
export function fleetLabel(counts: { presetId: FleetPresetId; count: number }[]) {
  return counts
    .filter((c) => c.count > 0)
    .map((c) => `${c.count} × ${shortName(c.presetId)}`)
    .join(" + ");
}

type Comp = Record<DryTypeId, number>;
const compSize = (c: Comp) => c["40hc"] + c["40dv"] + c["20dv"];
const compTeu = (c: Comp) => c["40hc"] * 2 + c["40dv"] * 2 + c["20dv"];
const superset = (a: Comp, b: Comp) => DRY_TYPES.every((t) => a[t] >= b[t]);
/** The same mix with some 40 ft swapped for 40 ft high cubes — no better, so not worth showing. */
const hcVariant = (c: Comp, a: Comp) => c["20dv"] === a["20dv"] && c["40hc"] + c["40dv"] === a["40hc"] + a["40dv"] && c["40hc"] > a["40hc"];
const expand = (c: Comp): DryTypeId[] => DRY_TYPES.flatMap((t) => new Array<DryTypeId>(c[t]).fill(t));
const compOf = (seq: DryTypeId[]): Comp => ({ "40hc": seq.filter((t) => t === "40hc").length, "40dv": seq.filter((t) => t === "40dv").length, "20dv": seq.filter((t) => t === "20dv").length });
const compLabel = (c: Comp) => fleetLabel(DRY_TYPES.map((t) => ({ presetId: t, count: c[t] })));

/** Out-of-gauge settings an item needs in an open top or flat rack, or null if it's beyond the planning limits. */
function oogOverrides(item: CargoItem, id: FleetPresetId): Partial<ContainerSpec> | null {
  const s = getPreset(id).spec;
  const o: Partial<ContainerSpec> = {};
  if (item.height > s.height) {
    if (item.height > ADVISOR_LIMITS.maxOogHeight) return null;
    o.allowOverHeight = true;
    o.maxCargoHeight = Math.max(s.maxCargoHeight ?? 0, Math.ceil(item.height));
  }
  if (kindOf(s) === "flat_rack") {
    const across = item.rotate ? Math.min(item.length, item.width) : item.width;
    if (across > s.width) {
      const need = Math.ceil((across - s.width) / 2);
      if (need > ADVISOR_LIMITS.maxOverhang) return null;
      o.allowOverWidth = true;
      o.maxOverhang = Math.max(s.maxOverhang ?? 0, need);
    }
  }
  return o;
}

/** Combine several items' out-of-gauge settings (the largest of each). */
function mergeOverrides(list: Partial<ContainerSpec>[]): Partial<ContainerSpec> {
  const out: Partial<ContainerSpec> = {};
  for (const o of list) {
    if (o.allowOverHeight) {
      out.allowOverHeight = true;
      out.maxCargoHeight = Math.max(out.maxCargoHeight ?? 0, o.maxCargoHeight ?? 0);
    }
    if (o.allowOverWidth) {
      out.allowOverWidth = true;
      out.maxOverhang = Math.max(out.maxOverhang ?? 0, o.maxOverhang ?? 0);
    }
  }
  return out;
}

const DRY_WHY: Partial<Record<UnplacedReason, (i: CargoItem, s: ContainerSpec) => string>> = {
  too_tall: (i, s) => `${i.height} cm tall — taller than a closed container (${s.height} cm inside)`,
  door_height: (i, s) => `${i.height} cm tall — too tall for a closed container's doors (${s.doorHeight} cm)`,
  too_wide: (_i, s) => `too wide for a closed container (${s.width} cm inside)`,
  door_width: (_i, s) => `too wide for a closed container's doors (${s.doorWidth} cm)`,
  too_long: (_i, s) => `longer than a closed container (${s.length} cm inside)`,
  too_heavy: (i, s) => `one unit (${kg(i.weight)}) is heavier than a closed container's payload (${kg(s.maxPayload)})`,
};

/**
 * Recommend the best mix of containers for the whole shipment.
 * `clock` is injectable for tests; the default uses wall-clock time.
 */
export function adviseFleet(
  inputItems: CargoItem[],
  settings: AdviceSettings,
  opts: { indicators?: Indicators; now?: Date; clock?: () => number; limits?: Partial<Record<"maxContainers" | "maxEvaluations" | "timeBudgetMs" | "options" | "collect", number>> } = {},
): AdviceResult {
  const limits: Record<"maxContainers" | "maxEvaluations" | "timeBudgetMs" | "options" | "collect", number> = { ...ADVISOR_LIMITS, ...opts.limits };
  const clock = opts.clock ?? (() => Date.now());
  const started = clock();
  const overBudget = () => clock() - started > limits.timeBudgetMs;
  const indicators = opts.indicators ?? DEFAULT_INDICATORS;
  const now = opts.now ?? new Date();
  const items = inputItems.map((c) => ({ ...c, name: c.name.trim() }));
  const n = items.length;
  const currency = settings.currency?.trim() ?? "";
  const types = DRY_TYPES.filter((t) => settings.types.includes(t));
  const usable = types.length ? types : DRY_TYPES;
  const cap = settings.payloadCap && settings.payloadCap > 0 ? settings.payloadCap : undefined;
  const rates = settings.rates ?? {};
  const notes: string[] = [];

  const specOf = (id: FleetPresetId, overrides: Partial<ContainerSpec> = {}): ContainerSpec => {
    const base = { ...getPreset(id).spec, ...overrides };
    return cap ? { ...base, maxPayload: Math.min(base.maxPayload, cap) } : base;
  };
  const zero = () => new Array<number>(n).fill(0);
  const unitVol = items.map(cbmPerItem);
  const volOf = (counts: number[]) => counts.reduce((s, c, i) => s + c * unitVol[i]!, 0);
  const weightOf = (counts: number[]) => counts.reduce((s, c, i) => s + c * items[i]!.weight, 0);
  const unitsOf = (counts: number[]) => counts.reduce((s, c) => s + c, 0);
  const allPlaced = (counts: number[]) => counts.every((c) => c === 0);
  let packs = 0;
  /** Pack as much of `counts` as fits into one container; returns the placed count per cargo type. */
  const packCounts = (spec: ContainerSpec, counts: number[]) => {
    packs++;
    const { best } = packBest(
      items.map((it, i) => ({ ...it, quantity: counts[i]! })),
      spec,
    );
    const placed = zero();
    for (const p of best.placements) placed[p.cargoIndex]!++;
    return placed;
  };

  // ── 1. Standard vs special cargo ─────────────────────────────────────────
  const dryFit = items.map((it) => usable.filter((t) => feasibleOrientations(it, containerMm(specOf(t))).options.length > 0));
  const standard = items.map((it, i) => (dryFit[i]!.length ? it.quantity : 0));
  const special: SpecialCargo[] = [];
  const unplaceable: UnplaceableCargo[] = [];
  const specialPlan: { kind: "open_top" | "flat_rack"; idx: number[] }[] = [];
  const largestDry = specOf(usable[0]!);
  items.forEach((it, i) => {
    if (dryFit[i]!.length || it.quantity <= 0) return;
    const dryReason = feasibleOrientations(it, containerMm(largestDry)).reason;
    // An item that only an unticked closed container could take.
    const otherDry = DRY_TYPES.filter((t) => !usable.includes(t) && feasibleOrientations(it, containerMm(specOf(t))).options.length > 0);
    if (otherDry.length) notes.push(`${it.name} would fit a ${shortName(otherDry[0]!)} container — tick it to compare it with the special container used below.`);
    for (const kind of ["open_top", "flat_rack"] as const) {
      const fits = presetsOfKind(kind)
        .map((p) => p.id as FleetPresetId)
        .find((id) => {
          const o = oogOverrides(it, id);
          return o !== null && feasibleOrientations(it, containerMm(specOf(id, o))).options.length > 0;
        });
      if (fits) {
        const group = specialPlan.find((g) => g.kind === kind) ?? (specialPlan.push({ kind, idx: [] }), specialPlan[specialPlan.length - 1]!);
        group.idx.push(i);
        const o = oogOverrides(it, fits)!;
        const s = getPreset(fits).spec;
        special.push({
          cargoIndex: i,
          name: it.name,
          units: it.quantity,
          presetId: fits,
          why: (DRY_WHY[dryReason ?? "too_tall"] ?? DRY_WHY.too_tall!)(it, largestDry),
          overHeight: o.allowOverHeight ? Math.max(0, Math.ceil(it.height - s.height)) : 0,
          overhang: o.allowOverWidth ? (o.maxOverhang ?? 0) : 0,
        });
        return;
      }
    }
    // Nothing takes it: explain against the most generous flat rack.
    const fr = specOf("40fr", { allowOverHeight: true, maxCargoHeight: ADVISOR_LIMITS.maxOogHeight, allowOverWidth: true, maxOverhang: ADVISOR_LIMITS.maxOverhang });
    const r = feasibleOrientations(it, containerMm(fr)).reason;
    const reason =
      r === "too_long"
        ? `Longer than any container in the planner (a 40 ft flat rack deck is ${fr.length} cm).`
        : r === "too_heavy"
          ? cap
            ? `One unit (${kg(it.weight)}) is heavier than your maximum weight per container (${kg(cap)}).`
            : `One unit (${kg(it.weight)}) is heavier than any container's payload (${kg(fr.maxPayload)} on a 40 ft flat rack).`
          : r === "too_tall"
            ? `Taller than the ${ADVISOR_LIMITS.maxOogHeight} cm planning limit for out-of-gauge cargo.`
            : `Too wide even for a flat rack with ${ADVISOR_LIMITS.maxOverhang} cm of overhang on each side.`;
    unplaceable.push({ cargoIndex: i, name: it.name, units: it.quantity, reason: `${reason} It needs specialist (break-bulk or project) shipping.` });
  });

  // Special containers: the cheapest single type of the right kind that takes the whole group.
  const specialKey = (id: FleetPresetId, count: number) => (validRate(rates[id]) ? [0, rates[id]! * count, count] : [1, TEU_OF[id] * count, count]);
  const specialContainers: { presetId: FleetPresetId; spec: ContainerSpec; placed: number[] }[] = [];
  const fillSame = (id: FleetPresetId, spec: ContainerSpec, start: number[]) => {
    const out: number[][] = [];
    let left = start;
    while (!allPlaced(left) && out.length < limits.maxContainers) {
      const p = packCounts(spec, left);
      if (!unitsOf(p)) return null;
      out.push(p);
      left = left.map((c, i) => c - p[i]!);
    }
    return allPlaced(left) ? out : null;
  };
  for (const g of specialPlan) {
    const counts = zero();
    for (const i of g.idx) counts[i] = items[i]!.quantity;
    let best: { id: FleetPresetId; spec: ContainerSpec; placed: number[][] } | null = null;
    for (const p of presetsOfKind(g.kind)) {
      const id = p.id as FleetPresetId;
      const overrides = g.idx.map((i) => oogOverrides(items[i]!, id));
      if (overrides.some((o) => o === null)) continue;
      const spec = specOf(id, mergeOverrides(overrides as Partial<ContainerSpec>[]));
      if (g.idx.some((i) => !feasibleOrientations(items[i]!, containerMm(spec)).options.length)) continue;
      const placed = fillSame(id, spec, counts);
      if (placed && (!best || cmpKey(specialKey(id, placed.length), specialKey(best.id, best.placed.length)) < 0)) best = { id, spec, placed };
    }
    if (best) {
      for (const placed of best.placed) specialContainers.push({ presetId: best.id, spec: best.spec, placed });
      continue;
    }
    // No single type takes the whole group: give each item the smallest type that takes it.
    for (const i of g.idx) {
      const id = special.find((s) => s.cargoIndex === i)!.presetId;
      const spec = specOf(id, oogOverrides(items[i]!, id)!);
      const one = zero();
      one[i] = items[i]!.quantity;
      const placed = fillSame(id, spec, one);
      if (placed) for (const p of placed) specialContainers.push({ presetId: id, spec, placed: p });
      else {
        unplaceable.push({ cargoIndex: i, name: items[i]!.name, units: items[i]!.quantity, reason: "Couldn't be planned in an open top or flat rack." });
        special.splice(
          special.findIndex((s) => s.cargoIndex === i),
          1,
        );
      }
    }
  }

  // ── 2. Closed containers: fill each type on its own ──────────────────────
  const ratesComplete = types.length > 0 && types.every((t) => validRate(rates[t]));
  const costBasis: AdviceResult["costBasis"] = ratesComplete ? "rates" : "space";
  const dryCost = (c: Comp) => DRY_TYPES.reduce((s, t) => s + c[t] * (rates[t] ?? 0), 0);
  const keyOf = (c: Comp) => (ratesComplete ? [dryCost(c), compSize(c), compTeu(c), c["40hc"]] : [compTeu(c), compSize(c), c["40hc"]]);

  type Fill = { placed: number[][]; remaining: number[] };
  const memo = new Map<string, Fill>([["", { placed: [], remaining: standard }]]);
  const fill = (seq: DryTypeId[]): Fill => {
    const key = seq.join(",");
    const hit = memo.get(key);
    if (hit) return hit;
    const prev = fill(seq.slice(0, -1));
    const last = seq[seq.length - 1]!;
    const p = allPlaced(prev.remaining) ? zero() : packCounts(specOf(last), prev.remaining);
    const next = { placed: [...prev.placed, p], remaining: prev.remaining.map((c, i) => c - p[i]!) };
    memo.set(key, next);
    return next;
  };

  const hasStandard = !allPlaced(standard);
  const V = volOf(standard);
  const Wt = weightOf(standard);
  const singles: { t: DryTypeId; count: number }[] = [];
  const firstVol: Record<DryTypeId, number> = { "40hc": 0, "40dv": 0, "20dv": 0 };
  let complete = true;
  if (hasStandard)
    for (const t of usable) {
      const seq: DryTypeId[] = [];
      while (seq.length < limits.maxContainers) {
        if (overBudget()) {
          complete = false;
          break;
        }
        seq.push(t);
        const r = fill(seq);
        if (seq.length === 1) firstVol[t] = volOf(r.placed[0]!);
        if (allPlaced(r.remaining)) {
          singles.push({ t, count: seq.length });
          break;
        }
        if (!unitsOf(r.placed[seq.length - 1]!)) break; // nothing more fits this type
      }
    }

  // ── 3. Rank every plausible mix and try the cheapest first ──────────────
  let evaluated = 0;
  const planMemo = new Map<string, PlanResult | null>();
  const planFor = (key: string, id: FleetPresetId, spec: ContainerSpec, placed: number[]) => {
    if (planMemo.has(key)) return planMemo.get(key)!;
    const plan = planLoad({ presetId: id, container: spec, items: items.map((it, i) => ({ ...it, quantity: placed[i]! })), indicators, now });
    // The advisor already chose the containers, so drop one-click "try another container" suggestions.
    const out = plan.unplacedUnits ? null : { ...plan, recommendations: plan.recommendations.filter((r) => !r.action) };
    planMemo.set(key, out);
    return out;
  };
  const specialFleet: FleetContainer[] = [];
  specialContainers.forEach((s, k) => {
    const plan = planFor(`special#${k}`, s.presetId, s.spec, s.placed);
    if (plan) specialFleet.push({ presetId: s.presetId, spec: s.spec, plan, special: true });
  });

  const build = (comp: Comp | null, dry: FleetContainer[]): FleetOption => {
    const containers = [...dry, ...specialFleet];
    const counts: FleetOption["counts"] = [];
    for (const c of containers) {
      const e = counts.find((x) => x.presetId === c.presetId);
      if (e) e.count++;
      else counts.push({ presetId: c.presetId, count: 1 });
    }
    const sum = (f: (c: FleetContainer) => number) => containers.reduce((s, c) => s + f(c), 0);
    const cargoCbm = sum((c) => c.plan.totals.cbm);
    const capacityCbm = sum((c) => internalCbm(c.spec));
    const costKnown = counts.every((c) => validRate(rates[c.presetId]));
    return {
      id: counts.map((c) => `${c.presetId}x${c.count}`).join("+") + (comp ? "" : "-special"),
      label: fleetLabel(counts),
      tag: "recommended",
      counts,
      containers,
      containerCount: containers.length,
      teu: sum((c) => TEU_OF[c.presetId]),
      cost: costKnown && counts.length ? counts.reduce((s, c) => s + c.count * rates[c.presetId]!, 0) : null,
      units: sum((c) => c.plan.totals.units),
      cargoCbm,
      capacityCbm,
      utilization: capacityCbm > 0 ? (cargoCbm / capacityCbm) * 100 : 0,
      weight: sum((c) => c.plan.totals.weight),
      payload: sum((c) => c.spec.maxPayload),
      reasons: [],
    };
  };
  const tryComp = (comp: Comp): FleetOption | null => {
    const seq = expand(comp);
    const r = fill(seq);
    if (!allPlaced(r.remaining) || r.placed.some((p) => !unitsOf(p))) return null;
    const dry: FleetContainer[] = [];
    for (let k = 0; k < seq.length; k++) {
      const id = seq[k]!;
      const spec = specOf(id);
      const plan = planFor(seq.slice(0, k + 1).join(","), id, spec, r.placed[k]!);
      if (!plan) return null;
      dry.push({ presetId: id, spec, plan, special: false });
    }
    return build(comp, dry);
  };

  type Found = { comp: Comp; opt: FleetOption; single: boolean };
  const pool: Found[] = [];
  if (hasStandard) {
    const feasibleSingles = singles.map((s) => s.count);
    const maxN = Math.min(limits.maxContainers, (feasibleSingles.length ? Math.max(...feasibleSingles) : limits.maxContainers) + 2);
    const payloadOf = (t: DryTypeId) => specOf(t).maxPayload;
    const covered = (c: Comp) => dryFit.every((fit, i) => !standard[i] || fit.some((t) => c[t as DryTypeId] > 0));
    const singleComps = singles.map((s) => ({ "40hc": 0, "40dv": 0, "20dv": 0, [s.t]: s.count }) as Comp);
    const isSingle = (c: Comp) => DRY_TYPES.filter((t) => c[t] > 0).length === 1;
    const comps: Comp[] = [...singleComps];
    const most = (t: DryTypeId) => (usable.includes(t) ? maxN : 0);
    for (let a = 0; a <= most("40hc"); a++)
      for (let b = 0; a + b <= maxN && b <= most("40dv"); b++)
        for (let c = 0; a + b + c <= maxN && c <= most("20dv"); c++) {
          if (a + b + c === 0) continue;
          const comp: Comp = { "40hc": a, "40dv": b, "20dv": c };
          if (singleComps.some((s) => DRY_TYPES.every((t) => s[t] === comp[t]))) continue;
          // Plausible only if containers like these, filled as well as the first one was, could hold the cargo.
          const achievable = DRY_TYPES.reduce((s, t) => s + comp[t] * firstVol[t], 0);
          const payload = DRY_TYPES.reduce((s, t) => s + comp[t] * payloadOf(t), 0);
          if (achievable < V * 0.95 || payload < Wt || !covered(comp)) continue;
          comps.push(comp);
        }
    comps.sort((x, y) => cmpKey(keyOf(x), keyOf(y)));

    // When a high cube takes no more of this cargo than a standard 40 ft, swapping one for the other can't rescue a mix that failed.
    const hcAddsNothing = firstVol["40hc"] <= firstVol["40dv"] * 1.01 && dryFit.every((f, i) => !standard[i] || !f.includes("40hc") || f.includes("40dv"));
    const failed: Comp[] = [];
    for (const comp of comps) {
      if (pool.length >= limits.collect) break;
      if (pool.some((f) => superset(comp, f.comp) || hcVariant(comp, f.comp))) continue;
      if (hcAddsNothing && failed.some((f) => hcVariant(comp, f))) continue;
      if (evaluated >= limits.maxEvaluations || overBudget()) {
        complete = false;
        break;
      }
      evaluated++;
      const opt = tryComp(comp);
      if (opt) pool.push({ comp, opt, single: isSingle(comp) });
      else failed.push(comp);
    }
    // The single-type fills always carry everything: add them as "one container type" choices (and as a fallback).
    for (const comp of singleComps)
      if (!pool.some((f) => DRY_TYPES.every((t) => f.comp[t] === comp[t]))) {
        const opt = tryComp(comp);
        if (opt) pool.push({ comp, opt, single: true });
      }
    pool.sort((x, y) => cmpKey(keyOf(x.comp), keyOf(y.comp)));
  }

  // Choose the recommendation and up to two alternatives that each offer something different.
  const options: FleetOption[] = [];
  let bestComp: Comp | undefined;
  if (pool.length) {
    const first = pool[0]!;
    bestComp = first.comp;
    const chosen: Found[] = [first];
    const add = (f: Found | undefined, tag: FleetOption["tag"]) => {
      if (!f || chosen.includes(f) || chosen.length >= limits.options) return;
      f.opt.tag = tag;
      chosen.push(f);
    };
    // Fewer containers (usually bigger ones): fewer bookings, trucks and handling charges.
    add([...pool].filter((f) => f.opt.containerCount < first.opt.containerCount).sort((x, y) => x.opt.containerCount - y.opt.containerCount || cmpKey(keyOf(x.comp), keyOf(y.comp)))[0], "fewest");
    // One container type: simpler to book and load.
    if (!first.single) add(pool.find((f) => f.single), "single");
    // Anything else that isn't worse on both cost (or TEU) and the number of containers.
    const metric = (f: Found) => (ratesComplete ? dryCost(f.comp) : compTeu(f.comp));
    for (const f of pool)
      if (!chosen.some((c) => metric(c) <= metric(f) && c.opt.containerCount <= f.opt.containerCount && !(c.single === false && f.single))) add(f, "alternative");
    options.push(...chosen.map((c) => c.opt));
  } else if (specialFleet.length) options.push(build(null, []));

  // ── 4. Explanations (numbers only — nothing invented) ───────────────────
  const best = options[0];
  if (best) {
    const r: string[] = [];
    r.push(`Carries all ${plural(best.units, "unit")} (${m3(best.cargoCbm)}, ${kg(best.weight)}) in ${plural(best.containerCount, "container")} — ${best.teu} TEU, ${Math.round(best.utilization)}% of the space used.`);
    if (best.cost !== null) r.push(`Total at your rates: ${money(best.cost, currency)}${costBasis === "rates" && options.length > 1 ? " — the lowest of the mixes that fit" : ""}.`);
    // What one container fewer would leave behind (from the same fill, so the numbers match).
    if (bestComp && compSize(bestComp) > 1) {
      const seq = expand(bestComp).slice(0, -1);
      const left = fill(seq).remaining;
      if (!allPlaced(left)) r.push(`With ${compLabel(compOf(seq))} only, ${plural(unitsOf(left), "unit")} (${m3(volOf(left))}, ${kg(weightOf(left))}) would be left behind.`);
    } else if (bestComp && !bestComp["20dv"] && usable.includes("20dv") && memo.has("20dv")) {
      const left = memo.get("20dv")!.remaining;
      if (!allPlaced(left)) r.push(`A single 20 ft would take only ${int(unitsOf(standard) - unitsOf(left))} of the ${plural(unitsOf(standard), "unit")}.`);
    }
    const wPct = best.payload ? (best.weight / best.payload) * 100 : 0;
    if (wPct >= 50 && wPct > best.utilization * 1.5) r.push(`Weight, not space, sets the number of containers here: ${kg(best.weight)} against ${kg(best.payload)} of payload.`);
    best.reasons = r;

    for (const alt of options.slice(1)) {
      const parts: string[] = [];
      if (alt.cost !== null && best.cost !== null) {
        const d = alt.cost - best.cost;
        parts.push(d > 0 ? `${money(d, currency)} more at your rates` : d < 0 ? `${money(-d, currency)} less at your rates` : "the same cost at your rates");
      }
      const dt = alt.teu - best.teu;
      if (dt) parts.push(`${dt > 0 ? "+" : "−"}${Math.abs(dt)} TEU`);
      const dc = alt.containerCount - best.containerCount;
      if (dc) parts.push(dc > 0 ? `${plural(dc, "more container")}` : `${plural(-dc, "container")} fewer`);
      parts.push(`${Math.round(alt.utilization)}% of the space used`);
      const lead = alt.tag === "fewest" ? "Fewest containers — fewer bookings, trucks and handling charges" : alt.tag === "single" ? `${specialFleet.length ? "All closed containers the same type" : "One container type"} — simpler to book and load` : "Another mix that fits";
      alt.reasons = [`${lead}. Compared with the recommendation: ${parts.join(", ")}.`];
    }

    // Practical tips.
    const dry = best.containers.filter((c) => !c.special);
    const last = dry[dry.length - 1];
    if (last && last.plan.actualUtilization < 30)
      notes.push(
        dry.length === 1
          ? `Your cargo fills only about ${Math.round(last.plan.actualUtilization)}% of the ${shortName(last.presetId)} container. Compare a full-container price with an LCL (shared container) quote — for small shipments LCL is often cheaper.`
          : `The last ${shortName(last.presetId)} carries only ${m3(last.plan.totals.cbm)} (${Math.round(last.plan.actualUtilization)}% full). Ask for an LCL (shared container) quote for that part — it may cost less than another full container.`,
      );
    // Cargo that isn't marked stackable takes floor space per unit; stacking is a packaging question, so only point it out.
    const tallest = Math.max(...usable.map((t) => specOf(t).height));
    const flat = items.filter((it, i) => standard[i]! > 0 && !it.stackable && it.category !== "pallet" && it.height * 2 <= tallest).map((it) => it.name);
    if (flat.length && dry.length)
      notes.push(
        `${flat.slice(0, 3).join(", ")}${flat.length > 3 ? ` and ${flat.length - 3} more` : ""} ${flat.length === 1 ? "isn't" : "aren't"} marked as stackable, so every unit gets its own floor space. If the packaging allows stacking, tick Stackable in the cargo list — the plan updates and may need fewer containers.`,
      );
    for (const s of best.containers.filter((c) => c.special))
      if (s.plan.actualUtilization < 50 && dry.length) {
        notes.push(`The ${shortName(s.presetId)} carries only the cargo that needs it (${Math.round(s.plan.actualUtilization)}% of its space). If some of your other cargo can travel in it, and the carrier agrees, you may need one closed container fewer.`);
        break;
      }
  }
  if (special.length)
    notes.unshift(
      ...special.map((s) => {
        const oog = [s.overHeight ? `about ${s.overHeight} cm above the ${kindOf(getPreset(s.presetId).spec) === "flat_rack" ? "end walls" : "walls"}` : "", s.overhang ? `up to ${s.overhang} cm over each side of the deck` : ""].filter(Boolean);
        return `${s.name} is ${s.why}, so it's planned in a ${getPreset(s.presetId).name.replace(/ \(.*\)$/, "")}${oog.length ? ` as out-of-gauge cargo (${oog.join(" and ")}) — book it with the carrier as out of gauge; it usually costs more` : ""}.`;
      }),
    );
  if (cap) notes.push(`Each container is limited to ${kg(cap)} of cargo (your maximum weight per container).`);
  if (!ratesComplete && types.some((t) => validRate(rates[t])))
    notes.push(`Add a rate for ${types.filter((t) => !validRate(rates[t])).map(shortName).join(" and ")} (or untick ${types.filter((t) => !validRate(rates[t])).length === 1 ? "it" : "them"}) to rank the mixes by cost.`);
  if (!complete) notes.push("The search stopped early because this shipment is very large, so a slightly better mix may exist. Your forwarder can confirm.");

  return {
    items,
    settings: { ...settings, types: usable },
    options,
    costBasis,
    special,
    unplaceable,
    notes,
    complete,
    evaluated,
    generatedAt: now.toISOString(),
  };
}

/** All cargo of every container in an option, per cargo type (for checks and summaries). */
export function optionTotals(o: FleetOption, cargoTypes: number) {
  const placed = new Array<number>(cargoTypes).fill(0);
  for (const c of o.containers) for (const p of c.plan.pack.placements) placed[p.cargoIndex]!++;
  return placed;
}

/** "Container 2 of 3 · 20 ft". */
export const containerLabel = (o: FleetOption, k: number) => `Container ${k + 1} of ${o.containerCount} · ${shortName(o.containers[k]!.presetId)}`;

/** The same advice with every container re-planned for new weight indicators (same containers and cargo). */
export function withIndicators(a: AdviceResult, indicators: Indicators): AdviceResult {
  return {
    ...a,
    options: a.options.map((o) => ({
      ...o,
      containers: o.containers.map((c) => {
        const plan = planLoad({ presetId: c.presetId, container: c.plan.container, items: c.plan.items, indicators, now: new Date(c.plan.generatedAt) });
        return { ...c, plan: { ...plan, recommendations: plan.recommendations.filter((r) => !r.action) } };
      }),
    })),
  };
}
