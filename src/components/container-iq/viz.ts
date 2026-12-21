/**
 * ContainerIQ display helpers: cargo colours and number formatting.
 *
 * Cargo colours are the validated 8-slot categorical palette in fixed order.
 * From the 9th cargo type on, colours repeat WITH a pattern (stripes, then
 * dots) and every block carries its cargo number, so identity never relies on
 * colour alone.
 */
const SLOTS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"] as const;

export interface CargoStyle {
  fill: string;
  /** Text colour on top of the fill. */
  ink: string;
  pattern: "none" | "stripes" | "dots";
  /** 1-based cargo number shown on blocks and in legends. */
  number: number;
}

export function cargoStyle(index: number): CargoStyle {
  const fill = SLOTS[index % SLOTS.length]!;
  const round = Math.floor(index / SLOTS.length);
  return { fill, ink: fill === "#eda100" ? "#0b0b0b" : "#ffffff", pattern: round === 0 ? "none" : round === 1 ? "stripes" : "dots", number: index + 1 };
}

export const fmt = {
  int: (n: number) => Math.round(n).toLocaleString("en-IN"),
  kg: (n: number) => `${Math.round(n).toLocaleString("en-IN")} kg`,
  cbm: (n: number) => `${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 3 : 2 })} m³`,
  pct: (n: number) => `${n.toLocaleString("en-IN", { maximumFractionDigits: n < 10 ? 1 : 0 })}%`,
  cm: (mm: number) => `${(mm / 10).toLocaleString("en-IN", { maximumFractionDigits: 1 })} cm`,
  m: (mm: number) => `${(mm / 1000).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`,
  dims: (l: number, w: number, h: number) => `${l} × ${w} × ${h} cm`,
};
