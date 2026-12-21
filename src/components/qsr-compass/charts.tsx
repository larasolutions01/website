"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SERIES } from "./ui";

/**
 * Small dependency-free SVG charts for QSR Compass. Thin marks, one y-axis,
 * recessive grid, a legend for 2+ series, and a hover tooltip on every mark.
 * Colours: categorical brand blue / orange / violet (validated for CVD).
 */

const INK = "#0b1730";
const MUTED = "#6b7487";
const GRID = "#e6e9f0";

type Tip = { x: number; y: number; body: ReactNode } | null;

function useTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  // Draw SVGs at the container's real width so text stays at its true size.
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const show = (e: React.PointerEvent | React.FocusEvent, body: ReactNode) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const target = (e.target as Element).getBoundingClientRect();
    const px = "clientX" in e ? e.clientX : target.left + target.width / 2;
    const py = "clientY" in e ? e.clientY : target.top;
    setTip({ x: px - box.left, y: py - box.top, body });
  };
  const node = tip ? (
    <div
      role="status"
      className="pointer-events-none absolute z-10 max-w-[240px] -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-lg border border-line bg-white px-3 py-2 text-xs text-fg shadow-lg"
      style={{ left: Math.max(60, Math.min(tip.x, (ref.current?.clientWidth ?? 0) - 60)), top: tip.y }}
    >
      {tip.body}
    </div>
  ) : null;
  return { ref, show, hide: () => setTip(null), node, w };
}

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-body">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          {i.dash ? <span aria-hidden className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} /> : <span aria-hidden className="size-2.5 rounded-sm" style={{ background: i.color }} />}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};
const ticks = (min: number, max: number, count = 4) => {
  const step = (max - min) / count;
  return Array.from({ length: count + 1 }, (_, i) => min + i * step);
};
export const compact = (v: number) => {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  if (a >= 10000000) return `${s}${(a / 10000000).toFixed(1)}Cr`;
  if (a >= 100000) return `${s}${(a / 100000).toFixed(1)}L`;
  if (a >= 1000) return `${s}${(a / 1000).toFixed(0)}k`;
  return `${s}${Math.round(a)}`;
};

/* ------------------------------------------------------------------ */
/** Line chart with numeric x, optional vertical marker, zero line and crosshair tooltip. */
export function LineChart({
  series,
  xLabel,
  formatX = (x) => String(Math.round(x)),
  formatY = (y) => `₹${compact(y)}`,
  marker,
  height = 260,
  ariaLabel,
}: {
  series: { name: string; color: string; points: { x: number; y: number }[]; dash?: boolean }[];
  xLabel: string;
  formatX?: (x: number) => string;
  formatY?: (y: number) => string;
  marker?: { x: number; label: string };
  height?: number;
  ariaLabel: string;
}) {
  const t = useTip();
  const [hover, setHover] = useState<number | null>(null);
  const W = t.w;
  const H = height;
  const pad = { l: 56, r: 16, t: 12, b: 36 };
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const xMin = Math.min(...all.map((p) => p.x));
  const xMax = Math.max(...all.map((p) => p.x));
  const yLo = Math.min(0, ...all.map((p) => p.y));
  const yHi = Math.max(0, ...all.map((p) => p.y));
  const yMax = niceMax(yHi);
  const yMin = yLo < 0 ? -niceMax(-yLo) : 0;
  const sx = (x: number) => pad.l + ((x - xMin) / (xMax - xMin || 1)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b);
  const xs = (series[0]?.points ?? []).map((p) => p.x);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * (W - pad.l - pad.r) + pad.l;
    let best = 0;
    xs.forEach((x, i) => {
      if (Math.abs(sx(x) - fx) < Math.abs(sx(xs[best]!) - fx)) best = i;
    });
    setHover(best);
    t.show(
      e,
      <div>
        <p className="font-semibold">
          {xLabel}: {formatX(xs[best]!)}
        </p>
        {series.map((s) => (
          <p key={s.name} className="mt-0.5 flex items-center gap-1.5">
            <span className="size-2 rounded-sm" style={{ background: s.color }} />
            {s.name}: <span className="tabular-nums">{formatY(s.points[best]?.y ?? NaN)}</span>
          </p>
        ))}
      </div>,
    );
  };

  return (
    <div ref={t.ref} className="relative">
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: s.color, dash: s.dash }))} />}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {ticks(yMin, yMax).map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(v)} y2={sy(v)} stroke={v === 0 ? "#b8c0cf" : GRID} strokeWidth={1} />
            <text x={pad.l - 8} y={sy(v)} dy="0.32em" textAnchor="end" fontSize={11} fill={MUTED}>
              {formatY(v)}
            </text>
          </g>
        ))}
        {ticks(xMin, xMax, 5).map((v) => (
          <text key={v} x={sx(v)} y={H - pad.b + 16} textAnchor="middle" fontSize={11} fill={MUTED}>
            {formatX(v)}
          </text>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 4} textAnchor="middle" fontSize={11} fill={MUTED}>
          {xLabel}
        </text>
        {marker && marker.x >= xMin && marker.x <= xMax && (
          <g>
            <line x1={sx(marker.x)} x2={sx(marker.x)} y1={pad.t} y2={H - pad.b} stroke={INK} strokeDasharray="4 4" strokeWidth={1.5} />
            <text x={sx(marker.x) + 6} y={pad.t + 12} fontSize={11} fontWeight={600} fill={INK}>
              {marker.label}
            </text>
          </g>
        )}
        {series.map((s) => (
          <polyline key={s.name} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dash ? "6 4" : undefined} strokeLinejoin="round" points={s.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} />
        ))}
        {hover !== null && (
          <g>
            <line x1={sx(xs[hover]!)} x2={sx(xs[hover]!)} y1={pad.t} y2={H - pad.b} stroke="#9aa4b6" strokeWidth={1} />
            {series.map((s) => (s.points[hover] ? <circle key={s.name} cx={sx(s.points[hover]!.x)} cy={sy(s.points[hover]!.y)} r={4.5} fill={s.color} stroke="#fff" strokeWidth={2} /> : null))}
          </g>
        )}
        <rect
          x={pad.l}
          y={pad.t}
          width={W - pad.l - pad.r}
          height={H - pad.t - pad.b}
          fill="transparent"
          onPointerMove={onMove}
          onPointerLeave={() => {
            setHover(null);
            t.hide();
          }}
        />
      </svg>
      {t.node}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/** Grouped vertical columns around a zero baseline (positive and negative values). */
export function ColumnChart({
  categories,
  series,
  formatY = (y) => `₹${compact(y)}`,
  height = 240,
  ariaLabel,
}: {
  categories: string[];
  series: { name: string; color: string; values: (number | null)[] }[];
  formatY?: (y: number) => string;
  height?: number;
  ariaLabel: string;
}) {
  const t = useTip();
  const W = t.w;
  const H = height;
  const pad = { l: 56, r: 12, t: 12, b: 40 };
  const vals = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
  const yMax = niceMax(Math.max(0, ...vals));
  const yMin = Math.min(0, ...vals) < 0 ? -niceMax(-Math.min(...vals)) : 0;
  const sy = (y: number) => pad.t + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b);
  const band = (W - pad.l - pad.r) / categories.length;
  const gap = 2;
  const bw = Math.min(44, (band * 0.7 - gap * (series.length - 1)) / series.length);
  const zero = sy(0);
  return (
    <div ref={t.ref} className="relative">
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {ticks(yMin, yMax).map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(v)} y2={sy(v)} stroke={v === 0 ? "#b8c0cf" : GRID} />
            <text x={pad.l - 8} y={sy(v)} dy="0.32em" textAnchor="end" fontSize={11} fill={MUTED}>
              {formatY(v)}
            </text>
          </g>
        ))}
        {categories.map((c, i) => {
          const groupW = series.length * bw + (series.length - 1) * gap;
          const x0 = pad.l + i * band + (band - groupW) / 2;
          return (
            <g key={c}>
              {series.map((s, j) => {
                const v = s.values[i];
                if (v === null || v === undefined || !Number.isFinite(v)) return null;
                const y = sy(v);
                const h = Math.max(1, Math.abs(y - zero));
                const top = v >= 0 ? y : zero;
                const x = x0 + j * (bw + gap);
                const r = Math.min(4, bw / 2, h);
                // Rounded data-end, square at the baseline.
                const d =
                  v >= 0
                    ? `M${x},${zero} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${zero} Z`
                    : `M${x},${zero} V${top + h - r} Q${x},${top + h} ${x + r},${top + h} H${x + bw - r} Q${x + bw},${top + h} ${x + bw},${top + h - r} V${zero} Z`;
                const body = (
                  <div>
                    <p className="font-semibold">{c}</p>
                    <p className="mt-0.5 flex items-center gap-1.5">
                      <span className="size-2 rounded-sm" style={{ background: s.color }} />
                      {series.length > 1 ? `${s.name}: ` : ""}
                      <span className="tabular-nums">{formatY(v)}</span>
                    </p>
                  </div>
                );
                return (
                  <g key={s.name}>
                    <path d={d} fill={s.color} />
                    <rect x={x - 2} y={Math.min(top, zero) - 6} width={bw + 4} height={h + 12} fill="transparent" tabIndex={0} onPointerMove={(e) => t.show(e, body)} onFocus={(e) => t.show(e, body)} onPointerLeave={t.hide} onBlur={t.hide} aria-label={`${c} ${s.name} ${formatY(v)}`} />
                  </g>
                );
              })}
              <text x={pad.l + i * band + band / 2} y={H - pad.b + 16} textAnchor="middle" fontSize={11} fill={INK}>
                {c.length > 18 ? `${c.slice(0, 17)}…` : c}
              </text>
            </g>
          );
        })}
      </svg>
      {t.node}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/** One row per item: a capacity track, the expected volume bar and a break-even tick. */
export function BulletRows({ rows, unit = "orders/day" }: { rows: { label: string; capacity: number; expected: number; breakEven: number | null; note?: string }[]; unit?: string }) {
  const t = useTip();
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => [r.capacity, r.expected, r.breakEven ?? 0])));
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <div ref={t.ref} className="relative">
      <Legend
        items={[
          { label: "Expected orders", color: SERIES[0] },
          { label: "Daily capacity", color: "#dfe5f0" },
          { label: "Break-even", color: INK, dash: true },
        ]}
      />
      <ul className="space-y-3">
        {rows.map((r) => {
          const body = (
            <div>
              <p className="font-semibold">{r.label}</p>
              <p>Expected: {Math.round(r.expected)} {unit}</p>
              <p>Capacity: {Math.round(r.capacity)} {unit}</p>
              <p>Break-even: {r.breakEven === null ? "not reachable" : `${Math.ceil(r.breakEven)} ${unit}`}</p>
            </div>
          );
          return (
            <li key={r.label}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-fg">{r.label}</span>
                <span className="tabular-nums text-muted">{r.note}</span>
              </div>
              <div tabIndex={0} aria-label={`${r.label}: expected ${Math.round(r.expected)}, capacity ${Math.round(r.capacity)}, break-even ${r.breakEven === null ? "not reachable" : Math.ceil(r.breakEven)}`} onPointerMove={(e) => t.show(e, body)} onFocus={(e) => t.show(e, body)} onPointerLeave={t.hide} onBlur={t.hide} className="relative h-5 rounded bg-transparent outline-offset-2">
                <div className="absolute inset-y-0 left-0 rounded bg-[#dfe5f0]" style={{ width: pct(r.capacity) }} />
                <div className="absolute inset-y-1 left-0 rounded-r" style={{ width: pct(r.expected), background: SERIES[0] }} />
                {r.breakEven !== null && <div className="absolute -inset-y-1 w-0 border-l-2 border-dashed" style={{ left: pct(r.breakEven), borderColor: INK }} />}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
        <span>0</span>
        <span>
          {Math.round(max / 2)} {unit}
        </span>
        <span>{Math.round(max)}</span>
      </div>
      {t.node}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/** Horizontal magnitude bars (single hue), sorted by the caller. */
export function BarList({ rows, format, color = SERIES[0] }: { rows: { label: string; value: number; note?: string }[]; format: (v: number) => string; color?: string }) {
  const t = useTip();
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <div ref={t.ref} className="relative">
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs sm:grid-cols-[minmax(0,12rem)_1fr_auto]">
            <span className="truncate text-body">{r.label}</span>
            <span className="relative h-3" onPointerMove={(e) => t.show(e, <span>{r.label}: {format(r.value)}{r.note ? ` · ${r.note}` : ""}</span>)} onPointerLeave={t.hide}>
              <span className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${(Math.abs(r.value) / max) * 100}%`, background: color }} />
            </span>
            <span className="tabular-nums text-fg">{format(r.value)}</span>
          </li>
        ))}
      </ul>
      {t.node}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/** Diverging bars around zero: how much the monthly result moves per driver (±20%). */
export function Tornado({ rows, format }: { rows: { label: string; low: number; high: number }[]; format: (v: number) => string }) {
  const t = useTip();
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => [Math.abs(r.low), Math.abs(r.high)])));
  const half = (v: number) => `${(Math.abs(v) / max) * 50}%`;
  return (
    <div ref={t.ref} className="relative">
      <Legend
        items={[
          { label: "Driver 20% worse", color: SERIES[1] },
          { label: "Driver 20% better", color: SERIES[0] },
        ]}
      />
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,8rem)_1fr] items-center gap-3 text-xs sm:grid-cols-[minmax(0,11rem)_1fr]">
            <span className="truncate text-body">{r.label}</span>
            <span
              className="relative h-4"
              onPointerMove={(e) =>
                t.show(
                  e,
                  <div>
                    <p className="font-semibold">{r.label}</p>
                    <p>20% worse: {format(r.low)} a month</p>
                    <p>20% better: {format(r.high)} a month</p>
                  </div>,
                )
              }
              onPointerLeave={t.hide}
            >
              <span className="absolute inset-y-0 left-1/2 w-px bg-[#b8c0cf]" />
              <span className="absolute inset-y-0.5 rounded-l" style={{ right: "50%", width: half(Math.min(r.low, r.high)), background: SERIES[1] }} />
              <span className="absolute inset-y-0.5 rounded-r" style={{ left: "50%", width: half(Math.max(r.low, r.high)), background: SERIES[0] }} />
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-1 grid grid-cols-[minmax(0,8rem)_1fr] gap-3 text-[11px] tabular-nums text-muted sm:grid-cols-[minmax(0,11rem)_1fr]">
        <span />
        <span className="flex justify-between">
          <span>{format(-max)}</span>
          <span>0</span>
          <span>{format(max)}</span>
        </span>
      </div>
      {t.node}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/** Rows × columns heatmap, one blue hue light→dark; unobserved cells are hatched. */
export function Heatmap({ rows, columns, unit }: { rows: { label: string; note?: string; values: (number | null)[]; intensity: (number | null)[] }[]; columns: { label: string; sub?: string }[]; unit: string }) {
  const t = useTip();
  const shade = (i: number) => {
    // Sequential ramp in OKLCH-ish steps of the brand blue.
    const steps = ["#eef3ff", "#d6e2ff", "#adc5ff", "#7fa2ff", "#4f7dff", "#2864ff", "#1a46c4"];
    return steps[Math.min(steps.length - 1, Math.round(i * (steps.length - 1)))];
  };
  return (
    <div ref={t.ref} className="relative overflow-x-auto">
      <table className="w-full min-w-[520px] border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th className="w-40 text-left font-medium text-muted" scope="col">
              Site
            </th>
            {columns.map((c) => (
              <th key={c.label} scope="col" className="text-center font-medium text-body">
                {c.label}
                {c.sub && <span className="block text-[10px] font-normal text-muted">{c.sub}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="pr-2 text-left font-medium text-fg">
                <span className="line-clamp-2">{r.label}</span>
                {r.note && <span className="block text-[10px] font-normal text-muted">{r.note}</span>}
              </th>
              {r.values.map((v, i) => {
                const it = r.intensity[i] ?? null;
                const dark = it !== null && it > 0.55;
                const body = (
                  <span>
                    {r.label} · {columns[i]?.label}: {v === null ? "not observed" : `${v} ${unit}`}
                  </span>
                );
                return (
                  <td key={i} className="p-0">
                    <div
                      tabIndex={0}
                      onPointerMove={(e) => t.show(e, body)}
                      onFocus={(e) => t.show(e, body)}
                      onPointerLeave={t.hide}
                      onBlur={t.hide}
                      className="flex h-11 items-center justify-center rounded-md font-semibold tabular-nums"
                      style={
                        v === null
                          ? { background: "repeating-linear-gradient(45deg,#f3f5f9,#f3f5f9 4px,#e4e8f0 4px,#e4e8f0 6px)", color: MUTED }
                          : { background: shade(it ?? 0), color: dark ? "#fff" : INK }
                      }
                    >
                      {v === null ? "—" : v}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {t.node}
    </div>
  );
}
