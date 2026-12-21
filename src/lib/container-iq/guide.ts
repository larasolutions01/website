/**
 * ContainerIQ — how each container type is loaded: the loading route for each
 * cargo type, a step-by-step loading guide, and type-specific assumptions.
 *
 * General good practice drawn from the TIS container pages (tis-gdv.de):
 * open tops are packed from above by crane or through the doors with the
 * header swung out; their roof bows also contribute to container stability;
 * flat racks carry their full payload only when the load is spread evenly;
 * lashing rings sit in the side rails, corner posts and (flat racks) floor,
 * typically rated about 1,000 kg (open top), 2,000 kg (20 ft flat rack) and
 * 4,000 kg (40 ft flat rack). None of this is a certified securing plan.
 */
import type { CargoItem } from "./cargo";
import { kindOf, type ContainerKind, type ContainerSpec } from "./containers";
import { fitsRoof, toMm, type Dims, type Stack } from "./packing";

export type LoadingRoute = "doors" | "doors_or_roof" | "roof" | "doors_header" | "side_top";

export const ROUTE_TEXT: Record<LoadingRoute, string> = {
  doors: "Through the doors (forklift or pallet jack)",
  doors_or_roof: "Through the doors by forklift, or from above by crane",
  roof: "From above by crane, through the roof opening (tarpaulin and roof bows off)",
  doors_header: "Through the doors with the door header swung out and the roof bows off",
  side_top: "From the side or from above, by crane or forklift",
};

/** Loading route for each cargo type, from where its units were placed (null if none were placed). */
export function loadingRoutes(items: CargoItem[], stacks: Stack[], d: Dims): (LoadingRoute | null)[] {
  return items.map((item, i) => {
    const s = stacks.find((x) => x.cargoIndex === i);
    if (!s) return null;
    if (d.kind === "dry") return "doors";
    if (d.kind === "flat_rack") return "side_top";
    const H = toMm(item.height);
    const throughDoor = s.ly <= d.doorW && H <= d.doorH;
    const throughRoof = fitsRoof(s, d);
    if (throughDoor) return throughRoof ? "doors_or_roof" : "doors";
    return throughRoof ? "roof" : "doors_header";
  });
}

/** Step-by-step loading guide for a container type (general good practice, not a securing plan). */
export const LOADING_GUIDE: Record<ContainerKind, string[]> = {
  dry: [
    "Check the container is clean, dry and undamaged, and that the doors seal.",
    "Load from the front wall towards the doors, following the load order shown in the plan.",
    "Keep heavy items low and spread evenly along the length and across the width.",
    "Fill gaps and secure the load with dunnage, airbags or lashing to the lashing points, so nothing can shift.",
    "Make sure cargo at the door end can't fall out when the doors are opened.",
  ],
  open_top: [
    "Take off the tarpaulin and the roof bows over the area you are loading. Keep the bows: they also help the container's stability, so refit them wherever the cargo allows.",
    "For tall cargo going in through the doors, swing the door header out first.",
    "Lift each piece in by crane through the roof (or move it in through the doors) and set it down at its planned position, following the load order.",
    "Secure each piece to the lashing rings in the top and bottom side rails and corner posts. These rings are typically rated around 1,000 kg each, so heavy pieces need several lashings — follow a securing plan from a qualified person.",
    "Refit the roof bows, swing the header back and close the tarpaulin. Over-height cargo stops the tarpaulin closing over it, so it travels as out-of-gauge cargo.",
  ],
  flat_rack: [
    "Raise and lock the end walls (on collapsible flat racks) and check the deck and lashing points.",
    "Lay timber bedding under heavy or concentrated loads. A flat rack's full payload only applies when the weight is spread evenly over the floor structure.",
    "Lift each piece on by crane or forklift from the side or from above, following the load order. Centre pieces across the width so any overhang is equal on both sides, and keep the centre of gravity low and near the middle.",
    "Lash every piece to the rings on the side rails, corner posts and floor with chains or rated straps. Rings are typically rated around 2,000 kg (20 ft) or 4,000 kg (40 ft) — check the markings, and follow a securing plan from a qualified person.",
    "Protect the cargo from the weather if needed (there are no walls or roof), and book anything above the end walls or beyond the deck edges as out-of-gauge cargo.",
  ],
};

const COMMON_ASSUMPTIONS = [
  "Cargo stays upright; it is only turned on the floor (length ↔ width) where rotation is allowed.",
  "Stacks contain identical units of one cargo type, resting fully on each other, and never rise above the walls. Packaging strength and stability are not certified.",
  "Weight is assumed to be evenly spread within each unit; stacks spanning two zones are shared in proportion to their length in each.",
  "No dunnage, bracing, airbags or securing material is included, and no clearance is reserved for them.",
  "Weight-distribution flags are configurable planning indicators, not certified limits for axle loads, floor ratings, concentrated loads or CTU Code compliance.",
];

/** Assumptions shown with a plan and printed in the report, for its container type. */
export function assumptionsFor(c: Pick<ContainerSpec, "kind">): string[] {
  const kind = kindOf(c);
  if (kind === "open_top")
    return [
      "Dimensions are internal clear dimensions to the top rails; corrugation, roof bows, lashing points and wall damage are not modelled.",
      "Each unit goes in through the doors (header swung out, roof bows off, so door height doesn't limit it) or is lowered through the roof opening as placed; crane reach and slinging are not modelled.",
      "Over-height cargo is only planned when allowed, up to your height limit. Out-of-gauge acceptance depends on the carrier, vessel and route.",
      ...COMMON_ASSUMPTIONS,
    ];
  if (kind === "flat_rack")
    return [
      "Length is measured between the end walls, width is the deck width and height is the end-wall height above the deck; stanchions, lashing points and deck camber are not modelled.",
      "Cargo is loaded from the sides or from above; crane reach, forklift access and slinging are not modelled.",
      "Cargo wider than the deck is only planned when allowed: it is centred with equal overhang on both sides and occupies the full deck width along its length. Over-length cargo (end walls folded) is not planned.",
      "Out-of-gauge acceptance (over-height or over-width) depends on the carrier, vessel and route.",
      ...COMMON_ASSUMPTIONS,
    ];
  return [
    "Dimensions are internal clear dimensions; corrugation, door gaskets, lashing points and wall damage are not modelled.",
    "Units must pass through the door opening individually; loading equipment and manoeuvring space are not modelled.",
    ...COMMON_ASSUMPTIONS,
  ];
}
