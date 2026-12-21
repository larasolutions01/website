/**
 * ContainerIQ — CSV of every placed unit (same records as the diagram and PDF).
 */
import type { AdviceResult, FleetOption } from "./advisor";
import { getPreset } from "./containers";
import type { PlanResult } from "./plan";

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // neutralise spreadsheet formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const HEADER = ["load_order", "cargo_no", "cargo", "unit", "stack", "layer", "x_from_front_cm", "y_from_right_cm", "z_from_floor_cm", "length_along_container_cm", "width_cm", "height_cm", "turned_90", "weight_kg"];

const rowsOf = (r: PlanResult) => [
  ...r.pack.placements.map((p) => [p.sequence, p.cargoIndex + 1, p.name, p.unit, p.stackId, p.layer, p.x / 10, p.y / 10, p.z / 10, p.lx / 10, p.ly / 10, p.lz / 10, p.rotated ? "yes" : "no", p.weight]),
  ...r.pack.unplaced.map((u) => ["", r.items.findIndex((i) => i.id === u.cargoId) + 1, u.name, `${u.count} unplaced`, "", "", "", "", "", "", "", "", "", ""]),
];

const toCsv = (rows: unknown[][]) => rows.map((row) => row.map(esc).join(",")).join("\n");

export function placementsCsv(r: PlanResult) {
  return toCsv([HEADER, ...rowsOf(r)]);
}

export const csvFileName = (r: PlanResult) => `LARA-ContainerIQ-plan-${r.generatedAt.slice(0, 10)}.csv`;

/** Every placed unit of every container in a container-mix option (cargo numbers are the same in all containers). */
export function fleetCsv(o: FleetOption) {
  return toCsv([["container_no", "container_type", ...HEADER], ...o.containers.flatMap((c, k) => rowsOf(c.plan).map((row) => [k + 1, getPreset(c.presetId).shortName, ...row]))]);
}

export const fleetCsvFileName = (a: AdviceResult) => `LARA-ContainerIQ-container-mix-${a.generatedAt.slice(0, 10)}.csv`;
