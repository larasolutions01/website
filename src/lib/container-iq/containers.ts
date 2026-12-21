/**
 * ContainerIQ — container specifications.
 *
 * Presets are typical published reference values. Real equipment varies by
 * manufacturer, configuration, carrier and condition, so every value is
 * editable in the app and the user should confirm the figures for their
 * actual container. All lengths in centimetres, weights in kg.
 *
 * Open Top and Flat Rack figures follow the TIS (Transport Information
 * Service of the German insurers, tis-gdv.de) container tables:
 *  - Open Top: steel box with removable roof bows and tarpaulin and a door
 *    header that swings out; packed from above by crane or through the doors.
 *  - Flat Rack: a deck with two end walls (fixed or collapsible), no side
 *    walls and no roof; loaded from the sides or above. The maximum payload
 *    only applies when the load is spread evenly over the floor structure.
 */

export type ContainerKind = "dry" | "open_top" | "flat_rack";
export type ContainerPresetId = "20dv" | "40dv" | "40hc" | "20ot" | "40ot" | "20fr" | "40fr" | "custom";

export interface ContainerSpec {
  /** Container type (defaults to "dry"). */
  kind?: ContainerKind;
  /**
   * Internal (usable) dimensions, cm.
   * Flat rack: length between the end walls, deck width, and end-wall height above the deck.
   */
  length: number;
  width: number;
  height: number;
  /** Door opening, cm (not used for flat racks). */
  doorWidth: number;
  doorHeight: number;
  /** Maximum cargo payload, kg. */
  maxPayload: number;
  /** Open top: roof opening between the top rails, cm. */
  roofLength?: number;
  roofWidth?: number;
  /** Open top / flat rack: allow cargo taller than the walls (out of gauge). */
  allowOverHeight?: boolean;
  /** Planning limit for cargo height above the floor or deck when over-height is allowed, cm. */
  maxCargoHeight?: number;
  /** Flat rack: allow cargo wider than the deck, centred with equal overhang on both sides. */
  allowOverWidth?: boolean;
  /** Planning limit for overhang beyond each deck edge, cm. */
  maxOverhang?: number;
}

export interface ContainerPreset {
  id: ContainerPresetId;
  kind: ContainerKind;
  name: string;
  shortName: string;
  spec: ContainerSpec;
}

/** Standard ISO container width (8 ft). Cargo wider than this is over-width (out of gauge). */
export const ISO_WIDTH_CM = 243.8;

export const CONTAINER_PRESETS: ContainerPreset[] = [
  {
    id: "20dv",
    kind: "dry",
    name: "20 ft Standard Dry Container",
    shortName: "20 ft",
    spec: { kind: "dry", length: 589.8, width: 235.2, height: 239.3, doorWidth: 234.0, doorHeight: 228.0, maxPayload: 28200 },
  },
  {
    id: "40dv",
    kind: "dry",
    name: "40 ft Standard Dry Container",
    shortName: "40 ft",
    spec: { kind: "dry", length: 1203.2, width: 235.2, height: 239.3, doorWidth: 234.0, doorHeight: 228.0, maxPayload: 26700 },
  },
  {
    id: "40hc",
    kind: "dry",
    name: "40 ft High Cube Container",
    shortName: "40 ft HC",
    spec: { kind: "dry", length: 1203.2, width: 235.2, height: 269.8, doorWidth: 234.0, doorHeight: 258.5, maxPayload: 26500 },
  },
  {
    id: "20ot",
    kind: "open_top",
    name: "20 ft Open Top Container",
    shortName: "20 ft OT",
    spec: { kind: "open_top", length: 588.8, width: 234.5, height: 231.5, doorWidth: 233.5, doorHeight: 228.0, roofLength: 541.5, roofWidth: 220.5, maxPayload: 28230, allowOverHeight: false, maxCargoHeight: 290 },
  },
  {
    id: "40ot",
    kind: "open_top",
    name: "40 ft Open Top Container",
    shortName: "40 ft OT",
    spec: { kind: "open_top", length: 1202.9, width: 234.2, height: 232.6, doorWidth: 233.6, doorHeight: 228.0, roofLength: 1154.4, roofWidth: 223.0, maxPayload: 26670, allowOverHeight: false, maxCargoHeight: 290 },
  },
  {
    id: "20fr",
    kind: "flat_rack",
    name: "20 ft Flat Rack (collapsible end walls)",
    shortName: "20 ft FR",
    spec: { kind: "flat_rack", length: 567.5, width: 242.8, height: 227.0, doorWidth: 242.8, doorHeight: 227.0, maxPayload: 30150, allowOverHeight: false, maxCargoHeight: 290, allowOverWidth: false, maxOverhang: 20 },
  },
  {
    id: "40fr",
    kind: "flat_rack",
    name: "40 ft Flat Rack (fixed end walls)",
    shortName: "40 ft FR",
    spec: { kind: "flat_rack", length: 1183.2, width: 222.8, height: 198.1, doorWidth: 222.8, doorHeight: 198.1, maxPayload: 40800, allowOverHeight: false, maxCargoHeight: 260, allowOverWidth: false, maxOverhang: 20 },
  },
];

export const CUSTOM_PRESET: ContainerPreset = { id: "custom", kind: "dry", name: "Custom container", shortName: "Custom", spec: { ...CONTAINER_PRESETS[0]!.spec } };

export const getPreset = (id: ContainerPresetId) => (id === "custom" ? CUSTOM_PRESET : CONTAINER_PRESETS.find((p) => p.id === id)!);

export const kindOf = (c: Pick<ContainerSpec, "kind">): ContainerKind => c.kind ?? "dry";

export const KIND_INFO: Record<ContainerKind, { label: string; short: string; summary: string; bestFor: string; loading: string }> = {
  dry: {
    label: "Standard dry",
    short: "Dry",
    summary: "A closed steel box with a roof and doors at one end.",
    bestFor: "Cartons, pallets, crates and general cargo that fits through the doors.",
    loading: "Through the doors, usually by forklift or pallet jack, from the front wall towards the doors.",
  },
  open_top: {
    label: "Open Top",
    short: "Open Top",
    summary: "A box without a rigid roof: removable roof bows, a tarpaulin cover and a door header that swings out.",
    bestFor: "Tall, heavy or awkward cargo that has to be lifted in by crane, such as machinery, tall crates, glass and stone.",
    loading: "From above by crane through the roof opening, or through the doors with the header swung out.",
  },
  flat_rack: {
    label: "Flat Rack",
    short: "Flat Rack",
    summary: "A strong deck with two end walls (fixed or collapsible), and no side walls or roof.",
    bestFor: "Heavy machinery, vehicles, boats, pipes, timber and cargo too wide or too tall for a box.",
    loading: "From the sides or above, by crane or forklift.",
  },
};

export const presetsOfKind = (kind: ContainerKind) => CONTAINER_PRESETS.filter((p) => p.kind === kind);

/** Display name for a plan's container ("custom" depends on the chosen type). */
export function containerName(id: ContainerPresetId, spec: ContainerSpec, short = false) {
  if (id !== "custom") {
    const p = getPreset(id);
    return short ? p.shortName : p.name;
  }
  const kind = kindOf(spec);
  return kind === "dry" ? "Custom container" : `Custom ${KIND_INFO[kind].label.toLowerCase()}`;
}

/** Internal volume in cubic metres, from the internal dimensions. */
export const internalCbm = (c: Pick<ContainerSpec, "length" | "width" | "height">) => (c.length * c.width * c.height) / 1_000_000;

/** The next larger container of the same type, for "try a bigger container" suggestions. */
export function largerPreset(id: ContainerPresetId): ContainerPreset | null {
  const next: Partial<Record<ContainerPresetId, ContainerPresetId>> = { "20dv": "40dv", "40dv": "40hc", "20ot": "40ot", "20fr": "40fr" };
  const n = next[id];
  return n ? getPreset(n) : null;
}

export interface SpecIssue {
  field: keyof ContainerSpec;
  message: string;
}

/** Validate container figures (positive, openings no larger than the interior, sensible out-of-gauge limits). */
export function validateContainer(c: ContainerSpec): SpecIssue[] {
  const issues: SpecIssue[] = [];
  const kind = kindOf(c);
  const ok = (v: number | undefined): v is number => typeof v === "number" && Number.isFinite(v);
  const positive = (field: keyof ContainerSpec, label: string, max: number) => {
    const v = c[field] as number | undefined;
    if (!ok(v) || v <= 0) issues.push({ field, message: `${label} must be a positive number.` });
    else if (v > max) issues.push({ field, message: `${label} looks too large (max ${max.toLocaleString("en-IN")}).` });
  };
  const fr = kind === "flat_rack";
  positive("length", fr ? "Length between end walls" : "Internal length", 2000);
  positive("width", fr ? "Deck width" : "Internal width", 400);
  positive("height", fr ? "End-wall height" : "Internal height", 400);
  positive("maxPayload", "Maximum payload", 100000);
  if (!fr) {
    positive("doorWidth", "Door width", 400);
    positive("doorHeight", "Door height", 400);
    if (ok(c.doorWidth) && ok(c.width) && c.doorWidth > c.width) issues.push({ field: "doorWidth", message: "Door width can't be wider than the internal width." });
    if (ok(c.doorHeight) && ok(c.height) && c.doorHeight > c.height) issues.push({ field: "doorHeight", message: "Door height can't be taller than the internal height." });
  }
  if (kind === "open_top") {
    positive("roofLength", "Roof opening length", 2000);
    positive("roofWidth", "Roof opening width", 400);
    if (ok(c.roofLength) && ok(c.length) && c.roofLength > c.length) issues.push({ field: "roofLength", message: "The roof opening can't be longer than the internal length." });
    if (ok(c.roofWidth) && ok(c.width) && c.roofWidth > c.width) issues.push({ field: "roofWidth", message: "The roof opening can't be wider than the internal width." });
  }
  if (kind !== "dry" && c.allowOverHeight) {
    if (!ok(c.maxCargoHeight) || c.maxCargoHeight <= 0) issues.push({ field: "maxCargoHeight", message: "Enter the tallest cargo height you want to allow." });
    else if (ok(c.height) && c.maxCargoHeight <= c.height) issues.push({ field: "maxCargoHeight", message: `Must be more than the ${fr ? "end-wall" : "internal"} height (${c.height} cm) to allow over-height cargo.` });
    else if (c.maxCargoHeight > 600) issues.push({ field: "maxCargoHeight", message: "Looks too large (max 600 cm)." });
  }
  if (fr && c.allowOverWidth) {
    if (!ok(c.maxOverhang) || c.maxOverhang <= 0) issues.push({ field: "maxOverhang", message: "Enter the overhang you want to allow on each side." });
    else if (c.maxOverhang > 150) issues.push({ field: "maxOverhang", message: "Looks too large (max 150 cm per side)." });
  }
  return issues;
}
