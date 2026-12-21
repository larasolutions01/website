/**
 * ContainerIQ — volume (CBM) and weight arithmetic. Deterministic, no AI.
 *
 *   CBM per item          = (L cm × W cm × H cm) / 1,000,000
 *   Total cargo CBM       = Σ (CBM per item × quantity)
 *   Total cargo weight    = Σ (weight per item × quantity)
 *   Theoretical util. (%) = total cargo CBM / container internal CBM × 100
 */
import type { CargoItem } from "./cargo";
import { internalCbm, type ContainerSpec } from "./containers";

export const cbmPerItem = (c: Pick<CargoItem, "length" | "width" | "height">) => (c.length * c.width * c.height) / 1_000_000;

export function shipmentTotals(items: CargoItem[]) {
  let units = 0;
  let cbm = 0;
  let weight = 0;
  for (const c of items) {
    units += c.quantity;
    cbm += cbmPerItem(c) * c.quantity;
    weight += c.weight * c.quantity;
  }
  return { units, cbm, weight };
}

/** Share of the container's internal volume the cargo would occupy if volume alone mattered (can exceed 100%). */
export const theoreticalUtilization = (totalCbm: number, container: ContainerSpec) => {
  const cap = internalCbm(container);
  return cap > 0 ? (totalCbm / cap) * 100 : 0;
};

/** Round for display without hiding small values (e.g. 0.096 m³). */
export const roundCbm = (v: number) => Math.round(v * 1000) / 1000;
