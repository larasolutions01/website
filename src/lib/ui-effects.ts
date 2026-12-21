/**
 * Pure helpers behind the site's micro-interactions (kept free of React so they can be unit-tested).
 */

/**
 * Progress shown while a request has no real progress to report: rises quickly, then slows and
 * never reaches the end on its own (the caller fills it to 1 when the request actually finishes).
 * `elapsedMs` 0 → 0; 1 s → ~0.48; 3 s → ~0.80; tends to `ceiling`.
 */
export function pendingProgress(elapsedMs: number, ceiling = 0.9, halfLifeMs = 900): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return ceiling * (1 - Math.pow(0.5, elapsedMs / halfLifeMs));
}

/** Geometry of the squash switch thumb: it widens while pressed and stays anchored to the side it rests on. */
export function switchThumb({ checked, pressed, track, thumb, pad, stretch }: { checked: boolean; pressed: boolean; track: number; thumb: number; pad: number; stretch: number }) {
  const width = pressed ? thumb + stretch : thumb;
  const travel = track - pad * 2 - width;
  return { width, x: checked ? travel : 0 };
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * Where a menu should grow from: the centre of its trigger, in px relative to the panel's top-left.
 * Deliberately not clamped — a trigger above the panel gives a negative y, so the panel unfolds out of it.
 */
export function originFrom(trigger: Box, panel: Pick<Box, "left" | "top">) {
  return { x: Math.round(trigger.left + trigger.width / 2 - panel.left), y: Math.round(trigger.top + trigger.height / 2 - panel.top) };
}
