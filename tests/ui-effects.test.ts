import { describe, expect, it } from "vitest";
import { originFrom, pendingProgress, switchThumb } from "@/lib/ui-effects";

describe("pendingProgress", () => {
  it("starts at zero and ignores bad input", () => {
    expect(pendingProgress(0)).toBe(0);
    expect(pendingProgress(-50)).toBe(0);
    expect(pendingProgress(Number.NaN)).toBe(0);
  });

  it("rises monotonically and never passes the ceiling", () => {
    let prev = 0;
    for (const t of [100, 500, 900, 2000, 5000, 15_000]) {
      const p = pendingProgress(t);
      expect(p).toBeGreaterThan(prev);
      expect(p).toBeLessThan(0.9);
      prev = p;
    }
    expect(pendingProgress(10 * 60_000)).toBeLessThanOrEqual(0.9);
    expect(pendingProgress(900)).toBeCloseTo(0.45, 5);
  });
});

describe("switchThumb", () => {
  const geo = { track: 36, thumb: 16, pad: 2, stretch: 5 };

  it("rests on the left when off and the right when on", () => {
    expect(switchThumb({ ...geo, checked: false, pressed: false })).toEqual({ width: 16, x: 0 });
    expect(switchThumb({ ...geo, checked: true, pressed: false })).toEqual({ width: 16, x: 16 });
  });

  it("widens while pressed without leaving the track", () => {
    const off = switchThumb({ ...geo, checked: false, pressed: true });
    const on = switchThumb({ ...geo, checked: true, pressed: true });
    expect(off).toEqual({ width: 21, x: 0 });
    expect(on).toEqual({ width: 21, x: 11 });
    expect(on.x + on.width).toBe(geo.track - geo.pad * 2);
  });
});

describe("originFrom", () => {
  it("points at the trigger centre relative to the panel", () => {
    expect(originFrom({ left: 100, top: 50, width: 20, height: 20 }, { left: 40, top: 40 })).toEqual({ x: 70, y: 20 });
  });

  it("can sit outside the panel (trigger above it)", () => {
    expect(originFrom({ left: 330, top: 16, width: 40, height: 40 }, { left: 0, top: 72 })).toEqual({ x: 350, y: -36 });
  });
});
