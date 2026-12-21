import { describe, expect, it } from "vitest";
import { adviseFleet, optionTotals, type AdviceSettings } from "@/lib/container-iq/advisor";
import type { CargoItem } from "@/lib/container-iq/cargo";
import { overlaps } from "@/lib/container-iq/packing";

let seq = 0;
const cargo = (o: Partial<CargoItem> & Pick<CargoItem, "length" | "width" | "height" | "weight" | "quantity">): CargoItem => ({
  id: `t${++seq}`,
  name: o.name ?? `Cargo ${seq}`,
  category: "general",
  rotate: true,
  stackable: false,
  maxLayers: 1,
  maxTopLoad: 0,
  ...o,
});
const ALL: AdviceSettings = { types: ["20dv", "40dv", "40hc"] };
const NOW = new Date("2026-11-15T10:00:00Z");
const advise = (items: CargoItem[], s: AdviceSettings = ALL) => adviseFleet(items, s, { now: NOW, limits: { timeBudgetMs: 20_000 } });

/** Every unit of every cargo type is in exactly one container, with no overlaps. */
function expectComplete(items: CargoItem[], o: ReturnType<typeof advise>["options"][number]) {
  expect(optionTotals(o, items.length)).toEqual(items.map((i) => i.quantity));
  for (const c of o.containers) {
    expect(c.plan.unplacedUnits).toBe(0);
    expect(c.plan.placedWeight).toBeLessThanOrEqual(c.spec.maxPayload);
    const ps = c.plan.pack.placements;
    for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) expect(overlaps(ps[a]!, ps[b]!)).toBe(false);
  }
}

describe("container mix advisor", () => {
  it("recommends one 20 ft for a small shipment and suggests comparing LCL", () => {
    const items = [cargo({ name: "Cartons", length: 60, width: 40, height: 40, weight: 15, quantity: 40, stackable: true, maxLayers: 5 })];
    const a = advise(items);
    expect(a.options[0]!.label).toBe("1 × 20 ft");
    expect(a.options[0]!.teu).toBe(1);
    expectComplete(items, a.options[0]!);
    expect(a.notes.join(" ")).toMatch(/LCL/);
    expect(a.costBasis).toBe("space");
  });

  it("chooses one 40 ft over two 20 ft when the cargo needs more than a 20 ft", () => {
    // 36 non-stackable pallets: a 20 ft floor takes ~11, a 40 ft ~24.
    const items = [cargo({ name: "Pallets", length: 120, width: 100, height: 150, weight: 400, quantity: 20 })];
    const a = advise(items);
    const best = a.options[0]!;
    expect(best.teu).toBe(2);
    expect(best.containerCount).toBe(1);
    expectComplete(items, best);
    // A 20 ft floor takes 9 of these pallets, so two 20 ft aren't enough; three 20 ft are worse on both TEU and
    // container count, and a 40 ft HC adds nothing — so there's no alternative worth showing.
    expect(a.options.map((o) => o.label)).toEqual(["1 × 40 ft"]);
    expect(best.reasons.join(" ")).toMatch(/A single 20 ft would take only 9 of the 20 units/);
  });

  it("mixes container types when that saves space", () => {
    // ~1.3 × a 40 ft floor of non-stackable pallets → 1 × 40 ft + 1 × 20 ft (3 TEU) beats 2 × 40 ft (4 TEU).
    const items = [cargo({ name: "Pallets", length: 120, width: 100, height: 150, weight: 300, quantity: 30 })];
    const a = advise(items);
    const best = a.options[0]!;
    expect(best.teu).toBe(3);
    expect(best.containerCount).toBe(2);
    expect(best.counts.map((c) => c.presetId)).toContain("20dv");
    expectComplete(items, best);
    for (const o of a.options) expectComplete(items, o);
    // The alternative is the simpler one-type booking.
    expect(a.options.map((o) => [o.label, o.tag])).toEqual([
      ["1 × 40 ft + 1 × 20 ft", "recommended"],
      ["2 × 40 ft", "single"],
    ]);
    expect(a.options[1]!.reasons[0]).toMatch(/^One container type .*\+1 TEU/);
    expect(best.reasons.join(" ")).toMatch(/With 1 × 40 ft only, 8 units .* would be left behind/);
  });

  it("ranks by the user's rates when every ticked type has one", () => {
    const items = [cargo({ name: "Pallets", length: 120, width: 100, height: 150, weight: 300, quantity: 30 })];
    // A 40 ft at barely more than a 20 ft: two 40 ft (2 × 1,100) beat 40 ft + 20 ft (1,100 + 1,000)? No — 2,100 < 2,200.
    const cheap40 = advise(items, { ...ALL, rates: { "20dv": 1000, "40dv": 1100, "40hc": 1150 }, currency: "USD" });
    expect(cheap40.costBasis).toBe("rates");
    expect(cheap40.options[0]!.cost).toBe(2100);
    expect(cheap40.options[0]!.reasons.join(" ")).toMatch(/USD 2,100/);
    // Expensive 40s: three 20 ft could win.
    const pricey40 = advise(items, { ...ALL, rates: { "20dv": 500, "40dv": 2000, "40hc": 2100 } });
    expect(pricey40.options[0]!.counts).toEqual([{ presetId: "20dv", count: pricey40.options[0]!.containerCount }]);
    // …and fewer, bigger containers are offered as the alternative, with the extra cost spelled out.
    const fewest = pricey40.options.find((o) => o.tag === "fewest")!;
    expect(fewest.containerCount).toBeLessThan(pricey40.options[0]!.containerCount);
    expect(fewest.reasons[0]).toMatch(/^Fewest containers .* more at your rates/);
    // A partial set of rates doesn't rank by cost, and says what's missing.
    const partial = advise(items, { ...ALL, rates: { "20dv": 1000 } });
    expect(partial.costBasis).toBe("space");
    expect(partial.notes.join(" ")).toMatch(/Add a rate for 40 ft HC and 40 ft/);
  });

  it("lets payload, not space, decide for heavy cargo", () => {
    // 60 t of small, dense steel: space is no issue, payload is.
    const items = [cargo({ name: "Steel coils", length: 100, width: 100, height: 60, weight: 2000, quantity: 30 })];
    const a = advise(items);
    const best = a.options[0]!;
    expect(best.weight).toBe(60_000);
    expect(best.payload).toBeGreaterThanOrEqual(60_000);
    expectComplete(items, best);
    // Three 20 ft (28.2 t each) = 3 TEU beats 40 ft options (26.7 t each → 3 × 40 ft = 6 TEU).
    expect(best.label).toBe("3 × 20 ft");
    expect(best.reasons.join(" ")).toMatch(/Weight, not space/);
  });

  it("applies a maximum weight per container", () => {
    const items = [cargo({ name: "Steel coils", length: 100, width: 100, height: 60, weight: 2000, quantity: 30 })];
    const a = advise(items, { ...ALL, payloadCap: 20_000 });
    expect(a.options[0]!.containerCount).toBe(3);
    for (const c of a.options[0]!.containers) expect(c.plan.placedWeight).toBeLessThanOrEqual(20_000);
    const b = advise(items, { ...ALL, payloadCap: 18_000 });
    expect(b.options[0]!.containerCount).toBe(4);
    expect(b.notes.join(" ")).toMatch(/18,000 kg/);
  });

  it("puts cargo that only a high cube takes into the high cube", () => {
    const items = [
      cargo({ name: "Tall crate", length: 200, width: 150, height: 245, weight: 900, quantity: 1, rotate: false }),
      cargo({ name: "Cartons", length: 60, width: 40, height: 40, weight: 12, quantity: 60, stackable: true, maxLayers: 5 }),
    ];
    const a = advise(items);
    const best = a.options[0]!;
    expect(best.counts).toEqual([{ presetId: "40hc", count: 1 }]);
    expectComplete(items, best);
    // Without the high cube ticked, the tall crate needs an open top.
    const noHc = advise(items, { types: ["20dv", "40dv"] });
    expect(noHc.special.map((s) => s.name)).toEqual(["Tall crate"]);
    expect(noHc.special[0]!.presetId).toBe("20ot");
    expect(noHc.notes.join(" ")).toMatch(/would fit a 40 ft HC/);
    expectComplete(items, noHc.options[0]!);
  });

  it("sends over-height and over-width cargo to an open top or flat rack with the right settings", () => {
    const items = [
      cargo({ name: "Machine", length: 400, width: 200, height: 300, weight: 8000, quantity: 1, rotate: false }),
      cargo({ name: "Boat", length: 900, width: 280, height: 200, weight: 3000, quantity: 1, rotate: false }),
      cargo({ name: "Cartons", length: 60, width: 40, height: 40, weight: 12, quantity: 100, stackable: true, maxLayers: 5 }),
    ];
    const a = advise(items);
    const machine = a.special.find((s) => s.name === "Machine")!;
    const boat = a.special.find((s) => s.name === "Boat")!;
    expect(machine.presetId).toBe("20ot");
    expect(machine.overHeight).toBe(69);
    expect(boat.presetId).toBe("40fr");
    expect(boat.overhang).toBe(29);
    const best = a.options[0]!;
    expectComplete(items, best);
    const ot = best.containers.find((c) => c.presetId === "20ot")!;
    expect(ot.special).toBe(true);
    expect(ot.spec.allowOverHeight).toBe(true);
    expect(ot.plan.oog).not.toBeNull();
    const fr = best.containers.find((c) => c.presetId === "40fr")!;
    expect(fr.spec.allowOverWidth).toBe(true);
    expect(a.notes.join(" ")).toMatch(/out of gauge/);
    // The cartons go in a closed container, never the special ones.
    expect(best.containers.filter((c) => !c.special).length).toBe(1);
  });

  it("points out cargo that could stack but isn't marked stackable (never assumes it)", () => {
    const flat = [cargo({ name: "Cartons", category: "carton", length: 60, width: 40, height: 40, weight: 15, quantity: 400 })];
    const a = advise(flat);
    expect(a.notes.join(" ")).toMatch(/Cartons isn't marked as stackable/);
    expect(a.options[0]!.containers.every((c) => c.plan.pack.stacks.every((st) => st.units === 1))).toBe(true);
    // Allowing stacking needs fewer containers; pallets and stackable cargo get no tip.
    const stacked = advise([{ ...flat[0]!, stackable: true, maxLayers: 5 }]);
    expect(stacked.options[0]!.teu).toBeLessThan(a.options[0]!.teu);
    expect(stacked.notes.join(" ")).not.toMatch(/stackable/);
    expect(advise([{ ...flat[0]!, category: "pallet" }]).notes.join(" ")).not.toMatch(/stackable/);
  });

  it("reports cargo that fits no container", () => {
    const items = [
      cargo({ name: "Bridge girder", length: 1500, width: 100, height: 100, weight: 9000, quantity: 1 }),
      cargo({ name: "Cartons", length: 60, width: 40, height: 40, weight: 12, quantity: 10 }),
    ];
    const a = advise(items);
    expect(a.unplaceable).toHaveLength(1);
    expect(a.unplaceable[0]!.reason).toMatch(/Longer than any container/);
    expect(a.options[0]!.units).toBe(10);
  });

  it("keeps cargo numbers and colours the same in every container", () => {
    const items = [
      cargo({ name: "A", length: 120, width: 100, height: 150, weight: 300, quantity: 30 }),
      cargo({ name: "B", length: 60, width: 40, height: 40, weight: 10, quantity: 50, stackable: true, maxLayers: 4 }),
    ];
    const best = advise(items).options[0]!;
    for (const c of best.containers) {
      expect(c.plan.items.map((i) => i.name)).toEqual(["A", "B"]);
      for (const p of c.plan.pack.placements) expect(p.name).toBe(items[p.cargoIndex]!.name);
      // No one-click "try another container" buttons inside an advised plan.
      expect(c.plan.recommendations.some((r) => r.action)).toBe(false);
    }
  });

  it("is deterministic and stops at its time budget with a usable answer", () => {
    const items = [cargo({ name: "Pallets", length: 120, width: 100, height: 150, weight: 300, quantity: 30 })];
    expect(JSON.stringify(advise(items).options.map((o) => o.label))).toBe(JSON.stringify(advise(items).options.map((o) => o.label)));
    let t = 0;
    const rushed = adviseFleet(items, ALL, { now: NOW, clock: () => (t += 1000), limits: { timeBudgetMs: 2500 } });
    expect(rushed.complete).toBe(false);
    expect(rushed.options.length).toBeGreaterThan(0);
    expectComplete(items, rushed.options[0]!);
    expect(rushed.notes.join(" ")).toMatch(/stopped early/);
  });
});

describe("container mix reports and AI summary", () => {
  const items = [
    cargo({ name: "Pallets", length: 120, width: 100, height: 150, weight: 300, quantity: 30 }),
    cargo({ name: "Machine", length: 400, width: 200, height: 300, weight: 8000, quantity: 1, rotate: false }),
  ];
  const a = advise(items, { ...ALL, rates: { "20dv": 1000, "40dv": 1600, "40hc": 1700, "20ot": 2500 }, currency: "USD" });
  const o = a.options[0]!;

  it("writes one CSV row per placed unit with its container", async () => {
    const { fleetCsv } = await import("@/lib/container-iq/report-csv");
    const lines = fleetCsv(o).split("\n");
    expect(lines[0]).toMatch(/^container_no,container_type,load_order,cargo_no,cargo/);
    expect(lines.length - 1).toBe(31);
    expect(lines.filter((l) => l.includes(",Machine,"))).toHaveLength(1);
    expect(lines.find((l) => l.includes(",Machine,"))).toMatch(/^\d+,20 ft OT,/);
  });

  it("renders a summary page and every container's report in one PDF", async () => {
    const { jsPDF } = await import("jspdf");
    const { renderFleetReport, renderReport } = await import("@/lib/container-iq/report-pdf");
    const doc = renderFleetReport(jsPDF, a, 0, { generatedLabel: "15 Nov 2026", compress: false });
    const raw = doc.output();
    expect(raw).toContain("Container Mix Report");
    expect(raw).toContain("Why this option");
    expect(raw).toContain(`Container ${o.containerCount} of ${o.containerCount}`);
    expect(raw).toContain("USD 5,100"); // 40 ft 1,600 + 20 ft 1,000 + 20 ft OT 2,500
    // One set of page numbers for the whole document; assumptions only once.
    const pages = doc.getNumberOfPages();
    expect(raw).toContain(`Page ${pages} of ${pages}`);
    expect(raw.split("Assumptions and limitations").length - 1).toBe(1);
    expect(pages).toBeGreaterThan(o.containerCount * 3);
    // A container's own report only lists the cargo in that container.
    const single = renderReport(jsPDF, o.containers.find((c) => c.special)!.plan, { compress: false }).output();
    expect(single).toContain("Machine");
    expect(single).not.toContain("Pallets -");
  });

  it("sends the AI only the computed numbers, in a shape the server accepts", async () => {
    const { adviceSummary, ADVICE_SUMMARY, parseAdviseResponse } = await import("@/lib/container-iq/advise-ai");
    const summary = adviceSummary(a);
    expect(ADVICE_SUMMARY.safeParse(summary).success).toBe(true);
    expect(JSON.stringify(summary).length).toBeLessThan(20_000);
    expect(summary.options[0]!.cost).toBe(5100);
    expect(summary.special[0]!.container).toMatch(/Open Top/);
    // Bad or oversized input is rejected by the server schema.
    expect(ADVICE_SUMMARY.safeParse({ ...summary, options: [] }).success).toBe(false);
    expect(ADVICE_SUMMARY.safeParse({ ...summary, cargo: [{ ...summary.cargo[0], name: "x".repeat(500) }] }).success).toBe(false);
    // The model's answer is validated and trimmed.
    expect(parseAdviseResponse({ headline: " Book 1 × 40 ft. ", points: ["a", "b", "c", "d", "e", "f"], tip: "" })).toEqual({ headline: "Book 1 × 40 ft.", points: ["a", "b", "c", "d", "e"] });
    expect(() => parseAdviseResponse({ points: ["a"] })).toThrow();
  });

  it("re-plans every container when the weight indicators change", async () => {
    const { withIndicators } = await import("@/lib/container-iq/advisor");
    const { DEFAULT_INDICATORS } = await import("@/lib/container-iq/weight");
    const b = withIndicators(a, { ...DEFAULT_INDICATORS, zoneSharePct: 34 });
    expect(b.options.map((x) => x.label)).toEqual(a.options.map((x) => x.label));
    expect(b.options[0]!.containers[0]!.plan.indicators.zoneSharePct).toBe(34);
    expect(b.options[0]!.containers[0]!.plan.pack.placements).toEqual(a.options[0]!.containers[0]!.plan.pack.placements);
  });
});
