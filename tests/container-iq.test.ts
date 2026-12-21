import { describe, expect, it } from "vitest";
import { exampleShipment, validateCargo, validateShipment, type CargoItem } from "@/lib/container-iq/cargo";
import { CONTAINER_PRESETS, getPreset, internalCbm, validateContainer, type ContainerSpec } from "@/lib/container-iq/containers";
import { cbmPerItem, shipmentTotals, theoreticalUtilization } from "@/lib/container-iq/cbm";
import { feasibleOrientations, containerMm, overlaps, packWith, stackRule, STRATEGIES, type Placement } from "@/lib/container-iq/packing";
import { analyzeWeight } from "@/lib/container-iq/weight";
import { FIT_STATUS_TEXT, planLoad } from "@/lib/container-iq/plan";

const toMmT = (cm: number) => Math.round(cm * 10);
const C20 = getPreset("20dv").spec;
const C40 = getPreset("40dv").spec;
let n = 0;
const cargo = (over: Partial<CargoItem> = {}): CargoItem => ({
  id: `t${++n}`,
  name: `Item ${n}`,
  category: "carton",
  length: 60,
  width: 40,
  height: 40,
  weight: 18,
  quantity: 1,
  rotate: true,
  stackable: false,
  maxLayers: 1,
  maxTopLoad: 0,
  ...over,
});
const plan = (items: CargoItem[], container: ContainerSpec = C20, presetId: "20dv" | "40dv" | "40hc" | "custom" = "20dv") => planLoad({ presetId, container, items, now: new Date("2026-11-13T00:00:00Z") });

/** Every placed unit is inside the container, no two overlap, and stacked units rest exactly on the one below. */
function assertValidGeometry(p: Placement[], c: ContainerSpec) {
  const d = containerMm(c);
  for (const u of p) {
    expect(u.x).toBeGreaterThanOrEqual(0);
    expect(u.y).toBeGreaterThanOrEqual(0);
    expect(u.z).toBeGreaterThanOrEqual(0);
    expect(u.x + u.lx).toBeLessThanOrEqual(d.L);
    expect(u.y + u.ly).toBeLessThanOrEqual(d.W);
    expect(u.z + u.lz).toBeLessThanOrEqual(d.H);
    if (u.layer > 1) {
      const below = p.find((b) => b.stackId === u.stackId && b.layer === u.layer - 1)!;
      expect(below).toBeTruthy();
      expect([below.x, below.y, below.lx, below.ly, below.z + below.lz]).toEqual([u.x, u.y, u.lx, u.ly, u.z]); // no overhang, no floating
      expect(below.cargoId).toBe(u.cargoId); // never mixes cargo types in a stack
    }
  }
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(overlaps(p[i]!, p[j]!), `${p[i]!.uid} overlaps ${p[j]!.uid}`).toBe(false);
}

describe("container specifications", () => {
  it("has dry, open top and flat rack presets with internal volume from their dimensions", () => {
    expect(CONTAINER_PRESETS.map((p) => p.id)).toEqual(["20dv", "40dv", "40hc", "20ot", "40ot", "20fr", "40fr"]);
    expect(CONTAINER_PRESETS.every((p) => (p.spec.kind ?? "dry") === p.kind)).toBe(true);
    expect(internalCbm(C20)).toBeCloseTo(33.2, 1);
    expect(internalCbm(C40)).toBeCloseTo(67.7, 1);
    expect(internalCbm(getPreset("40hc").spec)).toBeCloseTo(76.4, 1);
  });

  it("rejects impossible container figures", () => {
    expect(validateContainer(C20)).toEqual([]);
    const bad = validateContainer({ ...C20, length: 0, doorWidth: 300 });
    expect(bad.map((i) => i.field).sort()).toEqual(["doorWidth", "length"]);
  });
});

describe("cargo validation", () => {
  it("rejects zero/negative dimensions, invalid weights and impossible quantities", () => {
    const e = validateCargo(cargo({ name: "", length: 0, width: -5, height: NaN, weight: 0, quantity: 0 }));
    expect(Object.keys(e).sort()).toEqual(["height", "length", "name", "quantity", "weight", "width"]);
    expect(validateCargo(cargo({ quantity: 2.5 })).quantity).toMatch(/whole number/);
    expect(validateCargo(cargo({ stackable: true, maxLayers: 0 })).maxLayers).toBeTruthy();
    expect(validateCargo(cargo())).toEqual({});
  });

  it("checks the shipment as a whole", () => {
    expect(validateShipment([]).problems[0]).toMatch(/at least one/);
    expect(validateShipment([cargo({ quantity: 5000 }), cargo({ quantity: 5000 }), cargo({ quantity: 1 })]).ok).toBe(false);
    expect(validateShipment(exampleShipment()).ok).toBe(true);
  });
});

describe("CBM and weight", () => {
  it("computes CBM = L × W × H / 1,000,000 and totals", () => {
    expect(cbmPerItem({ length: 60, width: 40, height: 40 })).toBeCloseTo(0.096, 6);
    const t = shipmentTotals([cargo({ quantity: 100 }), cargo({ length: 120, width: 100, height: 140, weight: 480, quantity: 4 })]);
    expect(t.units).toBe(104);
    expect(t.cbm).toBeCloseTo(9.6 + 4 * 1.68, 6);
    expect(t.weight).toBe(1800 + 1920);
    expect(theoreticalUtilization(t.cbm, C20)).toBeCloseTo((t.cbm / internalCbm(C20)) * 100, 6);
  });
});

describe("packing", () => {
  it("places a single item at the front-right corner", () => {
    const r = plan([cargo({ length: 100, width: 100, height: 100, weight: 50 })]);
    expect(r.status).toBe("fits");
    expect(r.pack.placements).toHaveLength(1);
    expect(r.pack.placements[0]).toMatchObject({ x: 0, y: 0, z: 0, lx: 1000, ly: 1000, lz: 1000, layer: 1 });
    expect(r.placedCbm).toBeCloseTo(1, 6);
  });

  it("acceptance: 100 cartons in a 20 ft container — correct totals, valid layout, unplaced counted", () => {
    const r = plan([cargo({ name: "CTN", quantity: 100 })]);
    expect(r.totals).toEqual({ units: 100, cbm: expect.closeTo(9.6, 6), weight: 1800 });
    expect(r.placedUnits + r.unplacedUnits).toBe(100);
    expect(r.placedUnits).toBeGreaterThan(50); // one layer of 60×40 cm footprints
    expect(r.status).toBe("partial"); // stacking is off by default
    expect(r.pack.unplaced.every((u) => u.reason === "space")).toBe(true);
    assertValidGeometry(r.pack.placements, C20);
    // With stacking allowed (5 layers), everything fits in 20 stacks.
    const stacked = plan([cargo({ name: "CTN", quantity: 100, stackable: true, maxLayers: 5 })]);
    expect(stacked.status).toBe("fits");
    expect(stacked.pack.stacks).toHaveLength(20);
    expect(Math.max(...stacked.pack.placements.map((p) => p.layer))).toBe(5);
    assertValidGeometry(stacked.pack.placements, C20);
  });

  it("packs mixed cargo sizes without overlaps", () => {
    const r = plan(exampleShipment());
    assertValidGeometry(r.pack.placements, C20);
    expect(r.placedUnits + r.unplacedUnits).toBe(108);
  });

  it("rotates cargo only when allowed", () => {
    const narrowLong: ContainerSpec = { length: 200, width: 300, height: 250, doorWidth: 300, doorHeight: 250, maxPayload: 10000 };
    const turned = plan([cargo({ length: 250, width: 100, height: 100, rotate: true })], narrowLong, "custom");
    expect(turned.pack.placements[0]).toMatchObject({ rotated: true, lx: 1000, ly: 2500 });
    const fixed = plan([cargo({ length: 250, width: 100, height: 100, rotate: false })], narrowLong, "custom");
    expect(fixed.placedUnits).toBe(0);
    expect(fixed.pack.unplaced[0]!.reason).toBe("too_long");
    expect(fixed.status).toBe("does_not_fit");
  });

  it("never exceeds the maximum payload", () => {
    const r = plan([cargo({ length: 100, width: 100, height: 100, weight: 10000, quantity: 3 })]);
    expect(r.placedUnits).toBe(2);
    expect(r.placedWeight).toBeLessThanOrEqual(C20.maxPayload);
    expect(r.pack.unplaced).toEqual([expect.objectContaining({ reason: "payload", count: 1 })]);
    expect(r.warnings.some((w) => /exceeds the container's maximum payload/.test(w.text))).toBe(true);
  });

  it("explains oversized cargo: too tall, too tall for the door, too wide for the door, too heavy", () => {
    const d = containerMm(C20);
    expect(feasibleOrientations(cargo({ height: 300 }), d).reason).toBe("too_tall");
    expect(feasibleOrientations(cargo({ height: 230 }), d).reason).toBe("door_height"); // fits inside (239.3) but not the door (228)
    expect(feasibleOrientations(cargo({ length: 300, width: 235, rotate: false }), d).reason).toBe("door_width");
    expect(feasibleOrientations(cargo({ length: 700, width: 200 }), d).reason).toBe("too_long"); // fits the width, not the length
    expect(feasibleOrientations(cargo({ length: 700, width: 250 }), d).reason).toBe("too_wide"); // 250 cm is wider than 235.2 cm either way
    expect(feasibleOrientations(cargo({ weight: 30000 }), d).reason).toBe("too_heavy");
    const r = plan([cargo({ height: 230, quantity: 3 })]);
    expect(r.status).toBe("does_not_fit");
    expect(r.recommendations[0]!.text).toMatch(/taller than the door opening/);
  });

  it("fits exactly on the boundary and reports what doesn't fit", () => {
    const box: ContainerSpec = { length: 200, width: 100, height: 100, doorWidth: 100, doorHeight: 100, maxPayload: 5000 };
    const r = plan([cargo({ length: 100, width: 100, height: 100, quantity: 3 })], box, "custom");
    expect(r.placedUnits).toBe(2);
    expect(r.pack.placements.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [1000, 0],
    ]);
    expect(r.unplacedUnits).toBe(1);
    expect(r.status).toBe("partial");
    expect(r.actualUtilization).toBeCloseTo(100, 6);
  });

  it("stacks in layers within the height, layer and top-load limits", () => {
    const d = containerMm(C20);
    expect(stackRule(cargo({ height: 100, stackable: true, maxLayers: 5 }), d)).toMatchObject({ perStack: 2, limitedBy: "height" }); // 239.3 cm → 2 layers
    expect(stackRule(cargo({ height: 40, stackable: true, maxLayers: 3 }), d)).toMatchObject({ perStack: 3, limitedBy: "layers" });
    expect(stackRule(cargo({ height: 40, weight: 20, stackable: true, maxLayers: 5, maxTopLoad: 45 }), d)).toMatchObject({ perStack: 3, limitedBy: "top_load" }); // 2 × 20 kg on top ≤ 45
    expect(stackRule(cargo({ category: "pallet", stackable: false }), d)).toMatchObject({ perStack: 1, limitedBy: "not_stackable" });
    const r = plan([cargo({ height: 40, quantity: 12, stackable: true, maxLayers: 4 })]);
    expect(r.pack.placements.filter((p) => p.layer === 4)).toHaveLength(3);
    expect(r.pack.placements.every((p) => p.z === (p.layer - 1) * 400)).toBe(true);
    assertValidGeometry(r.pack.placements, C20);
  });

  it("keeps every strategy overlap-free on many deterministic random shipments", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let trial = 0; trial < 12; trial++) {
      const items = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () =>
        cargo({
          length: 20 + Math.round(rnd() * 140),
          width: 20 + Math.round(rnd() * 100),
          height: 20 + Math.round(rnd() * 150),
          weight: 5 + Math.round(rnd() * 300),
          quantity: 1 + Math.floor(rnd() * 40),
          rotate: rnd() > 0.3,
          stackable: rnd() > 0.5,
          maxLayers: 1 + Math.floor(rnd() * 4),
        }),
      );
      for (const s of STRATEGIES) {
        const r = packWith(s.id, items, C20);
        assertValidGeometry(r.placements, C20);
        expect(r.placedUnits + r.unplaced.reduce((a, u) => a + u.count, 0)).toBe(items.reduce((a, i) => a + i.quantity, 0));
      }
    }
  });

  it("places more in a bigger container (dimension changes are respected)", () => {
    const items = [cargo({ length: 120, width: 100, height: 140, weight: 400, quantity: 20 })];
    const small = plan(items, C20);
    const big = plan(items, C40, "40dv");
    expect(big.placedUnits).toBeGreaterThan(small.placedUnits);
    expect(small.recommendations.some((r) => r.action?.preset === "40dv")).toBe(true);
  });

  it("chooses the best strategy by placed volume, then units, then used length", () => {
    const r = plan(exampleShipment());
    const chosen = r.strategies.find((s) => s.chosen)!;
    for (const s of r.strategies) expect(chosen.placedCbm).toBeGreaterThanOrEqual(s.placedCbm - 1e-9);
  });

  it("handles thousands of units quickly", () => {
    const t0 = performance.now();
    const r = plan([cargo({ length: 30, width: 20, height: 20, weight: 4, quantity: 3000, stackable: true, maxLayers: 10 })], getPreset("40hc").spec, "40hc");
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(r.placedUnits).toBe(3000);
  });
});

describe("weight distribution", () => {
  it("computes the centre of mass as the weight-weighted average of centres", () => {
    const r = plan([cargo({ length: 100, width: 100, height: 100, weight: 100 }), cargo({ length: 100, width: 100, height: 100, weight: 300 })]);
    const p = r.pack.placements;
    const expected = p.reduce((a, u) => a + u.weight * (u.x + u.lx / 2), 0) / p.reduce((a, u) => a + u.weight, 0);
    expect(r.weight.com!.x).toBeCloseTo(expected, 6);
    expect(r.weight.totalKg).toBe(400);
  });

  it("shares a stack spanning two zones in proportion to its length in each, and splits left/right", () => {
    const L = 3000;
    const W = 2000;
    const a = analyzeWeight([{ id: 1, cargoId: "a", cargoIndex: 0, name: "A", x: 500, y: 0, lx: 1000, ly: 2000, units: 1, unitHeight: 500, unitWeight: 600, rotated: false, firstSequence: 1 }], L, W);
    // x 500–1500 mm: 500 mm in the front third (0–1000), 500 mm in the middle (1000–2000)
    expect(a.zones.map((z) => Math.round(z.kg))).toEqual([300, 300, 0]);
    expect(a.sides.leftKg).toBeCloseTo(300, 6);
    expect(a.com).toMatchObject({ x: 1000, y: 1000, z: 250 });
    expect(a.flags.zone).toBeNull(); // 50% is not above the 50% indicator
  });

  it("flags concentration with configurable indicators, and handles an empty plan", () => {
    const r = plan([cargo({ length: 100, width: 100, height: 100, weight: 900, quantity: 2 })]);
    expect(r.weight.flags.zone).toBe("front");
    expect(r.recommendations.some((x) => /concentrated toward the front/.test(x.text))).toBe(true);
    const relaxed = planLoad({ presetId: "20dv", container: C20, items: r.items, indicators: { zoneSharePct: 100, lateralImbalancePct: 100, footprintLoadKgPerM2: 1e9, lineLoadPct: 1e9 } });
    expect(relaxed.weight.flags).toEqual({ zone: null, lateral: null, footprint: false, lineLoad: false });
    const empty = analyzeWeight([], 5898, 2352);
    expect(empty.com).toBeNull();
    expect(empty.zones.every((z) => z.kg === 0 && z.pct === 0)).toBe(true);
  });
});

describe("statuses and messages", () => {
  it("uses the four documented fitting statuses", () => {
    expect(Object.values(FIT_STATUS_TEXT)).toEqual([
      "Fits in preliminary loading plan",
      "Partially fits",
      "Does not fit under current constraints",
      "No feasible arrangement found by current algorithm",
    ]);
  });
});

describe("reports (same records as the screen)", () => {
  it("builds a PDF with the totals, status, diagram page, coordinates and the preliminary-estimate notice", async () => {
    const { jsPDF } = await import("jspdf");
    const { renderReport, pdfText } = await import("@/lib/container-iq/report-pdf");
    const r = plan([cargo({ name: "CTN-100", quantity: 100 })]);
    const doc = renderReport(jsPDF, r, { generatedLabel: "13 Nov 2026", compress: false });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
    const raw = doc.output();
    expect(raw).toContain("LARA ContainerIQ");
    expect(raw).toContain("Preliminary planning estimate - not a certified loading or cargo-securing plan.");
    expect(raw).toContain("9.60 m3"); // total CBM
    expect(raw).toContain("1,800 kg"); // total weight
    expect(raw).toContain(FIT_STATUS_TEXT[r.status]);
    expect(raw).toContain(`${r.placedUnits} / ${r.unplacedUnits} units`);
    expect(raw).toContain("Stack positions and loading order");
    expect(pdfText("A — B → C ≤ D")).toBe("A - B -> C <= D");
  });

  it("adds a 3D view page when a snapshot of the plan is supplied", async () => {
    const { jsPDF } = await import("jspdf");
    const { renderReport } = await import("@/lib/container-iq/report-pdf");
    const r = plan([cargo({ name: "CTN-100", quantity: 100 })]);
    const png1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const without = renderReport(jsPDF, r, { compress: false });
    const withSnap = renderReport(jsPDF, r, { compress: false, snapshot3d: { dataUrl: png1x1, format: "PNG" } });
    expect(withSnap.getNumberOfPages()).toBe(without.getNumberOfPages() + 1);
    expect(withSnap.output()).toContain("Loading plan - 3D view");
    expect(without.output()).not.toContain("Loading plan - 3D view");
  });

  it("exports every placed unit to CSV with coordinates, plus unplaced counts", async () => {
    const { placementsCsv } = await import("@/lib/container-iq/report-csv");
    const r = plan([cargo({ name: "=CTN", quantity: 100 })]);
    const lines = placementsCsv(r).split("\n");
    expect(lines[0]).toBe("load_order,cargo_no,cargo,unit,stack,layer,x_from_front_cm,y_from_right_cm,z_from_floor_cm,length_along_container_cm,width_cm,height_cm,turned_90,weight_kg");
    expect(lines.length).toBe(1 + r.placedUnits + r.pack.unplaced.length);
    expect(lines[1]).toMatch(/^1,1,'=CTN,1,1,1,0,0,0,/); // formula-safe name, first unit at the front-right corner
  });
});

describe("3D view (drawn from the same placement records)", () => {
  it("draws one box per placed unit, at its exact position and size, in loading order", async () => {
    const THREE = await import("three");
    const { buildContainerScene } = await import("@/lib/container-iq/scene3d");
    const r = planLoad({ presetId: "20dv", container: C20, items: exampleShipment(), now: new Date("2026-11-13T00:00:00Z") });
    const s = buildContainerScene(r, { labels: false });
    expect(s.cargo!.count).toBe(r.placedUnits);
    const d = containerMm(C20);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    let lastSeq = 0;
    s.instanceToPlacement.forEach((idx, k) => {
      const p = r.pack.placements[idx]!;
      expect(p.sequence).toBeGreaterThan(lastSeq);
      lastSeq = p.sequence;
      s.cargo!.getMatrixAt(k, m);
      pos.setFromMatrixPosition(m);
      scale.setFromMatrixScale(m);
      // centre: container mm → metres, x along the length, y up, z across (scene centred on the floor centre)
      expect(pos.x).toBeCloseTo((p.x + p.lx / 2 - d.L / 2) / 1000, 6);
      expect(pos.y).toBeCloseTo((p.z + p.lz / 2) / 1000, 6);
      expect(pos.z).toBeCloseTo((p.y + p.ly / 2 - d.W / 2) / 1000, 6);
      // size: the true size minus a visual gap of at most 16 mm
      expect(p.lx / 1000 - scale.x).toBeGreaterThanOrEqual(0);
      expect(p.lx / 1000 - scale.x).toBeLessThanOrEqual(0.0161);
      expect(p.lz / 1000 - scale.y).toBeLessThanOrEqual(0.0161);
      expect(p.ly / 1000 - scale.z).toBeLessThanOrEqual(0.0161);
    });
    s.dispose();
  });

  it("filters by cargo type and layer, keeping the rest as ghosts", async () => {
    const { buildContainerScene } = await import("@/lib/container-iq/scene3d");
    const r = planLoad({ presetId: "20dv", container: C20, items: exampleShipment(), now: new Date("2026-11-13T00:00:00Z") });
    const s = buildContainerScene(r, { labels: false, hidden: new Set([1]), maxLayer: 2 });
    const expected = r.pack.placements.filter((p) => p.cargoIndex !== 1 && p.layer <= 2).length;
    expect(s.cargo!.count).toBe(expected);
    expect(s.instanceToPlacement.every((i) => r.pack.placements[i]!.cargoIndex !== 1 && r.pack.placements[i]!.layer <= 2)).toBe(true);
    s.dispose();
  });

  it("frames every camera view so the whole container is in shot", async () => {
    const THREE = await import("three");
    const { cameraFor } = await import("@/lib/container-iq/scene3d");
    for (const c of [C20, C40]) {
      const d = containerMm(c);
      const size = { L: d.L / 1000, W: d.W / 1000, H: d.H / 1000 };
      for (const aspect of [0.9, 1.6, 2.2]) {
        for (const view of ["iso", "top", "side", "doors"] as const) {
          const { pos, target } = cameraFor(view, size, aspect, 35);
          const cam = new THREE.PerspectiveCamera(35, aspect, 0.05, 300);
          cam.position.copy(pos);
          cam.lookAt(target);
          cam.updateMatrixWorld();
          for (const x of [-size.L / 2, size.L / 2])
            for (const y of [0, size.H])
              for (const z of [-size.W / 2, size.W / 2]) {
                const v = new THREE.Vector3(x, y, z).project(cam);
                expect(Math.abs(v.x)).toBeLessThanOrEqual(1);
                expect(Math.abs(v.y)).toBeLessThanOrEqual(1);
              }
        }
      }
    }
  });
});

describe("open top and flat rack containers", () => {
  const OT20 = getPreset("20ot").spec;
  const FR20 = getPreset("20fr").spec;
  const planIn = (items: CargoItem[], presetId: "20dv" | "20ot" | "20fr" | "40fr", container: ContainerSpec = getPreset(presetId).spec) => planLoad({ presetId, container, items, now: new Date("2026-11-13T00:00:00Z") });
  const machine = (over: Partial<CargoItem> = {}) => cargo({ name: "Machine", category: "general", length: 300, width: 200, height: 230, weight: 3000, rotate: false, ...over });

  it("loads cargo too tall for a dry box's doors into an open top, from above by crane", () => {
    const dry = planIn([machine()], "20dv");
    expect(dry.pack.unplaced[0]!.reason).toBe("door_height");
    const tip = dry.recommendations.find((r) => r.action?.preset === "20ot");
    expect(tip?.action?.overrides).toEqual({}); // 230 cm fits under the open top's walls
    const ot = planIn([machine()], "20ot");
    expect(ot.placedUnits).toBe(1);
    expect(ot.routes[0]).toBe("roof"); // taller than the door, fits the roof opening
    expect(ot.oog).toBeNull();
  });

  it("plans over-height cargo in an open top only when allowed, and reports how far it sticks out", () => {
    const tall = machine({ height: 260 });
    const blocked = planIn([tall], "20ot");
    expect(blocked.pack.unplaced[0]!.reason).toBe("too_tall");
    const allow = blocked.recommendations.find((r) => r.action?.label === "Allow over-height")!;
    expect(allow.action!.overrides).toEqual({ allowOverHeight: true, maxCargoHeight: 290 });
    const ok = planIn([tall], "20ot", { ...OT20, ...allow.action!.overrides });
    expect(ok.placedUnits).toBe(1);
    expect(ok.oog!.overHeight).toBe(2600 - 2315);
    expect(ok.warnings.some((w) => w.text.startsWith("Out-of-gauge cargo") && w.text.includes("tarpaulin"))).toBe(true);
    // Never above the user's limit
    expect(planIn([machine({ height: 300 })], "20ot", { ...OT20, allowOverHeight: true, maxCargoHeight: 290 }).placedUnits).toBe(0);
  });

  it("uses the doors or the roof opening of an open top, whichever the cargo fits", () => {
    const wideLow = machine({ width: 230, height: 200 }); // wider than the roof opening (220.5), fits the door (233.5)
    expect(planIn([wideLow], "20ot").routes[0]).toBe("doors");
    const tooWideForBoth = machine({ width: 234, height: 200 }); // fits inside (234.5) but neither opening
    expect(planIn([tooWideForBoth], "20ot").pack.unplaced[0]!.reason).toBe("opening");
  });

  it("centres over-width cargo on a flat rack with equal overhang, only when allowed", () => {
    const wide = cargo({ name: "Excavator", length: 400, width: 280, height: 150, weight: 8000, rotate: false });
    const blocked = planIn([wide], "20fr");
    expect(blocked.pack.unplaced[0]!.reason).toBe("too_wide");
    expect(blocked.recommendations.some((r) => r.action?.label === "Allow overhang")).toBe(true);
    const r = planIn([wide, cargo({ name: "Crate", length: 100, width: 100, height: 100, weight: 200, quantity: 2 })], "20fr", { ...FR20, allowOverWidth: true, maxOverhang: 20 });
    expect(r.placedUnits).toBe(3); // the excavator takes 4 m of the 5.67 m deck; two crates fit beside it
    const ex = r.pack.placements.find((p) => p.name === "Excavator")!;
    const W = toMmT(FR20.width);
    expect(ex.y).toBe(Math.floor((W - 2800) / 2)); // centred
    expect(-ex.y).toBeCloseTo(ex.y + ex.ly - W, -1); // equal overhang on both sides (±1 mm)
    expect(r.oog!.overhang).toBe(-ex.y);
    expect(r.oog!.overWidth).toBeGreaterThan(0); // 2.80 m is wider than the standard 2.44 m
    expect(r.routes[0]).toBe("side_top");
    // Nothing overlaps the over-width piece, and the crates stay on the deck
    for (const a of r.pack.placements) for (const b of r.pack.placements) if (a !== b) expect(overlaps(a, b)).toBe(false);
    for (const p of r.pack.placements.filter((x) => x.name === "Crate")) {
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.ly).toBeLessThanOrEqual(W);
    }
  });

  it("suggests a flat rack for cargo too wide for a dry box, and an open top for cargo too tall", () => {
    const wide = planIn([cargo({ name: "Boat", length: 500, width: 260, height: 180, weight: 2500, rotate: false })], "20dv");
    const fr = wide.recommendations.find((x) => x.action?.preset === "20fr")!;
    expect(fr.action!.overrides).toMatchObject({ allowOverWidth: true, maxOverhang: 20 });
    const tall = planIn([machine({ height: 250 })], "20dv");
    const ot = tall.recommendations.find((x) => x.action?.preset === "20ot")!;
    expect(ot.action!.overrides).toMatchObject({ allowOverHeight: true });
  });

  it("never stacks above the walls, even with over-height allowed", () => {
    const r = planIn([cargo({ length: 120, width: 100, height: 120, weight: 300, quantity: 6, stackable: true, maxLayers: 3 })], "20fr", { ...FR20, allowOverHeight: true, maxCargoHeight: 290 });
    expect(r.stackRules[0]!.perStack).toBe(1);
    expect(r.pack.placements.every((p) => p.z + p.lz <= toMmT(FR20.height))).toBe(true);
    expect(r.oog).toBeNull();
  });

  it("flags a concentrated load per metre of length against the evenly spread payload", () => {
    const short = planIn([cargo({ name: "Transformer", length: 200, width: 200, height: 200, weight: 20000, rotate: false })], "20fr");
    expect(short.weight.flags.lineLoad).toBe(true);
    expect(short.weight.lineLoad.peakKgPerM).toBeCloseTo(10000, 0);
    expect(short.weight.lineLoad.evenKgPerM).toBeCloseTo(30150 / 5.675, 0);
    expect(short.warnings.some((w) => w.text.startsWith("Concentrated load"))).toBe(true);
    const long = planIn([cargo({ name: "Beam", length: 500, width: 200, height: 100, weight: 20000, rotate: false })], "20fr");
    expect(long.weight.flags.lineLoad).toBe(false);
  });

  it("puts the container type, out-of-gauge cargo and the loading guide in the PDF", async () => {
    const { jsPDF } = await import("jspdf");
    const { renderReport } = await import("@/lib/container-iq/report-pdf");
    const r = planIn([cargo({ name: "Excavator", length: 420, width: 275, height: 255, weight: 9500, rotate: false })], "20fr", { ...FR20, allowOverHeight: true, maxCargoHeight: 290, allowOverWidth: true, maxOverhang: 20 });
    expect(r.oog).not.toBeNull();
    const raw = renderReport(jsPDF, r, { compress: false }).output();
    expect(raw).toContain("20 ft Flat Rack");
    expect(raw).toContain("Out-of-gauge cargo");
    expect(raw).toContain("How to load this flat rack");
    expect(raw).toContain("timber bedding");
  });

  it("validates open top and flat rack figures", () => {
    expect(validateContainer({ ...OT20, roofWidth: 300 }).map((i) => i.field)).toContain("roofWidth");
    expect(validateContainer({ ...FR20, allowOverHeight: true, maxCargoHeight: 200 }).map((i) => i.field)).toContain("maxCargoHeight");
    expect(validateContainer({ ...FR20, allowOverWidth: true, maxOverhang: 0 }).map((i) => i.field)).toContain("maxOverhang");
    expect(validateContainer(FR20)).toEqual([]);
    expect(validateContainer(OT20)).toEqual([]);
  });
});
