/**
 * ContainerIQ — cargo input and validation. Lengths in cm, weights in kg.
 */

export type CargoCategory = "carton" | "pallet" | "crate" | "general";

export const CARGO_CATEGORIES: { id: CargoCategory; label: string }[] = [
  { id: "carton", label: "Carton" },
  { id: "pallet", label: "Pallet" },
  { id: "crate", label: "Crate" },
  { id: "general", label: "General rectangular cargo" },
];

export interface CargoItem {
  id: string;
  name: string;
  category: CargoCategory;
  length: number;
  width: number;
  height: number;
  /** Gross weight per unit, kg. */
  weight: number;
  quantity: number;
  /** May be turned 90° on the floor (length ↔ width). Never tipped on its side. */
  rotate: boolean;
  stackable: boolean;
  /** Maximum layers in one stack (incl. the bottom unit). Used only when stackable. */
  maxLayers: number;
  /** Optional: maximum weight one unit may carry on top, kg. 0 / empty = not specified. */
  maxTopLoad: number;
}

/** Upper bounds that keep inputs realistic and the planner responsive. */
export const LIMITS = { maxDimension: 2000, maxWeight: 500000, maxQuantity: 5000, maxTotalUnits: 10000, maxCargoTypes: 100, maxLayers: 50 } as const;

let seq = 0;
export const newCargoId = () => `c${Date.now().toString(36)}${(++seq).toString(36)}`;

/** A blank row with sensible defaults (pallets default to non-stackable). */
export function blankCargo(category: CargoCategory = "carton"): CargoItem {
  return { id: newCargoId(), name: "", category, length: NaN, width: NaN, height: NaN, weight: NaN, quantity: 1, rotate: true, stackable: false, maxLayers: 2, maxTopLoad: 0 };
}

/** An untouched row (no name, no dimensions or weight) — replaced rather than kept when a document is read. */
export const isBlankCargo = (c: CargoItem) => !c.name.trim() && [c.length, c.width, c.height, c.weight].every((v) => !Number.isFinite(v));

export type CargoErrors = Partial<Record<keyof CargoItem, string>>;

const isPos = (v: number) => Number.isFinite(v) && v > 0;

/** Field errors for one cargo row (empty object = valid). */
export function validateCargo(c: CargoItem): CargoErrors {
  const e: CargoErrors = {};
  if (!c.name.trim()) e.name = "Give this cargo a name or SKU.";
  else if (c.name.trim().length > 40) e.name = "Keep the name under 40 characters.";
  for (const [k, label] of [
    ["length", "Length"],
    ["width", "Width"],
    ["height", "Height"],
  ] as const) {
    const v = c[k];
    if (!isPos(v)) e[k] = `${label} must be more than 0 cm.`;
    else if (v > LIMITS.maxDimension) e[k] = `${label} looks too large (max ${LIMITS.maxDimension} cm).`;
  }
  if (!isPos(c.weight)) e.weight = "Weight must be more than 0 kg.";
  else if (c.weight > LIMITS.maxWeight) e.weight = `Weight looks too large (max ${LIMITS.maxWeight.toLocaleString("en-IN")} kg).`;
  if (!Number.isInteger(c.quantity) || c.quantity < 1) e.quantity = "Quantity must be a whole number of at least 1.";
  else if (c.quantity > LIMITS.maxQuantity) e.quantity = `Quantity can be at most ${LIMITS.maxQuantity.toLocaleString("en-IN")} per row.`;
  if (c.stackable) {
    if (!Number.isInteger(c.maxLayers) || c.maxLayers < 1) e.maxLayers = "Layers must be a whole number of at least 1.";
    else if (c.maxLayers > LIMITS.maxLayers) e.maxLayers = `At most ${LIMITS.maxLayers} layers.`;
    if (c.maxTopLoad && (!Number.isFinite(c.maxTopLoad) || c.maxTopLoad < 0)) e.maxTopLoad = "Top load must be 0 or more kg.";
  }
  return e;
}

/** Validate the whole shipment: per-row errors plus shipment-level problems. */
export function validateShipment(items: CargoItem[]) {
  const rows: Record<string, CargoErrors> = {};
  for (const c of items) {
    const e = validateCargo(c);
    if (Object.keys(e).length) rows[c.id] = e;
  }
  const problems: string[] = [];
  if (!items.length) problems.push("Add at least one cargo item.");
  if (items.length > LIMITS.maxCargoTypes) problems.push(`Use at most ${LIMITS.maxCargoTypes} cargo types.`);
  const total = items.reduce((n, c) => n + (Number.isInteger(c.quantity) && c.quantity > 0 ? c.quantity : 0), 0);
  if (total > LIMITS.maxTotalUnits) problems.push(`The planner handles up to ${LIMITS.maxTotalUnits.toLocaleString("en-IN")} units per plan (you entered ${total.toLocaleString("en-IN")}).`);
  return { rows, problems, ok: !Object.keys(rows).length && !problems.length };
}

/** A realistic mixed demo shipment. */
export function exampleShipment(): CargoItem[] {
  return [
    { id: newCargoId(), name: "CTN-A Cartons", category: "carton", length: 60, width: 40, height: 40, weight: 18, quantity: 100, rotate: true, stackable: true, maxLayers: 5, maxTopLoad: 90 },
    { id: newCargoId(), name: "PLT-01 Pallets", category: "pallet", length: 120, width: 100, height: 140, weight: 480, quantity: 4, rotate: true, stackable: false, maxLayers: 1, maxTopLoad: 0 },
    { id: newCargoId(), name: "CRT-7 Crates", category: "crate", length: 110, width: 80, height: 90, weight: 210, quantity: 4, rotate: false, stackable: true, maxLayers: 2, maxTopLoad: 250 },
  ];
}
