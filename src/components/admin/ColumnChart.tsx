"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { VIZ, fmtInt } from "./format";

interface Series {
  name: string;
  color: string;
}
interface Bucket {
  label: string;
  values: number[];
  /** Opens the list behind this column. */
  href?: string;
}

/** Clean axis: a whole-number step of 1, 2 or 5 × 10ⁿ giving about four intervals. */
function niceScale(v: number) {
  const raw = Math.max(1, v / 4);
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  const step = Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p);
  const max = Math.max(step * 4, Math.ceil(v / step) * step);
  return { max, ticks: Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step) };
}

/** Path for a bar with 4px rounded top corners and a square base. */
function topRounded(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/**
 * Stacked (or single-series) columns over time, with a hover/focus tooltip,
 * a legend for 2+ series, and a table view so no value depends on hover.
 * `grouped` puts the series side by side instead, for things that don't add up
 * to one total, such as money in and money out.
 */
export function ColumnChart({
  buckets,
  series,
  label,
  height = 220,
  format = fmtInt,
  axisFormat = format,
  axisWidth = 40,
  grouped = false,
}: {
  buckets: Bucket[];
  series: Series[];
  label: string;
  height?: number;
  format?: (n: number) => string;
  axisFormat?: (n: number) => string;
  axisWidth?: number;
  grouped?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = { top: 10, right: 8, bottom: 26, left: axisWidth };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const totals = buckets.map((b) => b.values.reduce((a, v) => a + v, 0));
  const { max, ticks } = niceScale(Math.max(0, ...(grouped ? buckets.flatMap((b) => b.values) : totals)));
  const band = buckets.length ? plotW / buckets.length : plotW;
  const side = grouped ? series.length : 1; // columns next to each other in one band
  const barW = Math.max(3, Math.min(24, (band * 0.7 - 2 * (side - 1)) / side));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const labelEvery = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 58))));
  const allZero = totals.every((t) => t === 0);

  const onKey = (e: KeyboardEvent) => {
    if (!buckets.length) return;
    if (e.key === "ArrowRight") setActive((i) => Math.min(buckets.length - 1, (i ?? -1) + 1));
    else if (e.key === "ArrowLeft") setActive((i) => Math.max(0, (i ?? buckets.length) - 1));
    else if (e.key === "Escape") setActive(null);
    else if (e.key === "Enter" && active !== null && buckets[active]?.href) window.location.assign(buckets[active].href);
    else return;
    e.preventDefault();
  };

  const tipIndex = active;
  const tipX = tipIndex === null ? 0 : pad.left + band * tipIndex + band / 2;

  return (
    <div>
      {series.length > 1 && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-body" aria-label="Legend">
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div ref={wrap} className="relative">
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={`${label}. Use the left and right arrow keys to read each period.`}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
          className="block max-w-full overflow-visible rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? VIZ.axis : VIZ.grid} strokeWidth={1} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-current text-[11px] text-muted tabular-nums">
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {buckets.map((b, i) => {
            const cx = pad.left + band * i + band / 2;
            const x = cx - (barW * side + 2 * (side - 1)) / 2;
            let acc = 0;
            const top = b.values.reduce((last, v, si) => (v > 0 ? si : last), -1);
            return (
              <g key={b.label + i} opacity={active === null || active === i ? 1 : 0.55}>
                {b.values.map((v, si) => {
                  if (v <= 0) return null;
                  if (grouped) return <path key={si} d={topRounded(x + si * (barW + 2), y(v), barW, Math.max(1, y(0) - y(v)))} fill={series[si]?.color} />;
                  const y0 = y(acc);
                  acc += v;
                  const y1 = y(acc);
                  const gap = si > 0 && acc - v > 0 ? 2 : 0; // surface gap between stacked segments
                  const h = Math.max(1, y0 - y1 - gap);
                  return si === top ? (
                    <path key={si} d={topRounded(x, y1, barW, h)} fill={series[si]?.color} />
                  ) : (
                    <rect key={si} x={x} y={y1} width={barW} height={h} fill={series[si]?.color} />
                  );
                })}
                {i % labelEvery === 0 && (
                  <text x={cx} y={height - 8} textAnchor="middle" className="fill-current text-[11px] text-muted">
                    {b.label}
                  </text>
                )}
                {/* Hit target: the whole band, taller than the mark. */}
                <rect
                  className={b.href ? "cursor-pointer" : undefined}
                  onClick={b.href ? () => window.location.assign(b.href!) : undefined}
                  x={pad.left + band * i}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive((a) => (a === i ? null : a))}
                />
              </g>
            );
          })}
          {allZero && (
            <text x={pad.left + plotW / 2} y={pad.top + plotH / 2} textAnchor="middle" className="fill-current text-sm text-muted">
              Nothing recorded in this period yet
            </text>
          )}
        </svg>
        {tipIndex !== null && buckets[tipIndex] && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: Math.min(Math.max(8, tipX - 72), Math.max(8, width - 160)) }}
          >
            <p className="text-muted">{buckets[tipIndex].label}</p>
            <ul className="mt-1 space-y-0.5">
              {series.map((s, si) => (
                <li key={s.name} className="flex items-center gap-2">
                  <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: s.color }} />
                  <strong className="tabular-nums text-fg">{format(buckets[tipIndex]?.values[si] ?? 0)}</strong>
                  <span className="text-body">{s.name}</span>
                </li>
              ))}
              {series.length > 1 && !grouped && (
                <li className="border-t border-line pt-0.5 text-body">
                  Total <strong className="tabular-nums text-fg">{format(totals[tipIndex] ?? 0)}</strong>
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs font-medium text-accent">Show as table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-section-tint text-muted">
              <tr>
                <th className="px-3 py-2">Period</th>
                {series.map((s) => (
                  <th key={s.name} className="px-3 py-2 text-right">
                    {s.name}
                  </th>
                ))}
                {series.length > 1 && !grouped && <th className="px-3 py-2 text-right">Total</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {buckets.map((b, i) => (
                <tr key={b.label + i}>
                  <td className="px-3 py-1.5 text-body">{b.href ? <a href={b.href} className="text-accent hover:underline">{b.label}</a> : b.label}</td>
                  {b.values.map((v, si) => (
                    <td key={si} className="px-3 py-1.5 text-right tabular-nums text-fg">
                      {format(v)}
                    </td>
                  ))}
                  {series.length > 1 && !grouped && <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-fg">{format(totals[i] ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
