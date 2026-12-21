"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { PlanResult } from "@/lib/container-iq/plan";
import type { Stack } from "@/lib/container-iq/packing";
import { containerMm } from "@/lib/container-iq/packing";
import { cargoStyle, fmt } from "./viz";

export type LayerView = "all" | number;

interface Props {
  result: PlanResult;
  layer: LayerView;
  hidden: Set<number>;
  selected: number | null;
  onSelect: (stackId: number | null) => void;
  showWeight: boolean;
  zoom: number;
}

const PAD = { left: 34, right: 46, top: 26, bottom: 40 };

/**
 * Scaled top view of the container (front wall on the left, doors on the right).
 * Drawn only from the plan's placement records — never decorative.
 */
export function LoadDiagram({ result, layer, hidden, selected, onSelect, showWeight, zoom }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(720);
  const [hover, setHover] = useState<{ stack: Stack; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setAvail(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const d = containerMm(result.container);
  const fr = d.kind === "flat_rack";
  // Overhang beyond the deck edges (flat rack over-width), mm.
  const ov = Math.max(0, ...result.pack.stacks.map((st) => Math.max(-st.y, st.y + st.ly - d.W)));
  // px per mm: fit the width, but never draw the container less than ~120 px tall (it then scrolls sideways on phones).
  const fit = (avail - PAD.left - PAD.right) / d.L;
  const s = Math.max(fit, 120 / d.W) * zoom;
  const padTop = PAD.top + ov * s;
  const width = d.L * s + PAD.left + PAD.right;
  const height = d.W * s + padTop + PAD.bottom + ov * s;
  const X = (mm: number) => PAD.left + mm * s;
  const Y = (mm: number) => padTop + mm * s;

  const stacks = result.pack.stacks;
  const visible = useMemo(() => stacks.filter((st) => !hidden.has(st.cargoIndex) && (layer === "all" || st.units >= layer)), [stacks, hidden, layer]);
  const focusable = stacks.length <= 400;
  const scaleBarMm = d.L > 8000 ? 2000 : 1000;

  const tooltipFor = (st: Stack, evX: number, evY: number) => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box) return;
    setHover({ stack: st, x: evX - box.left + (wrap.current?.scrollLeft ?? 0), y: evY - box.top });
  };

  const onKey = (e: KeyboardEvent, st: Stack) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(selected === st.id ? null : st.id);
    }
  };

  return (
    <div ref={wrap} className="relative overflow-x-auto rounded-xl border border-line bg-white" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="group" aria-label={`Top view of the ${fmt.m(d.L)} long container with ${stacks.length} cargo stacks`} className="block select-none">
        <defs>
          <pattern id="ciq-stripes" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="transparent" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,0.55)" strokeWidth="2.5" />
          </pattern>
          <pattern id="ciq-dots" width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="1.2" fill="rgba(255,255,255,0.6)" />
          </pattern>
        </defs>

        {/* Container floor / flat rack deck (unused space shows as this tint) */}
        <rect x={X(0)} y={Y(0)} width={d.L * s} height={d.W * s} fill={fr ? "#f3ead8" : "#f1f5fb"} stroke="#0b1f45" strokeWidth={fr ? 1.25 : 2} strokeDasharray={fr ? "6 4" : undefined} />
        {d.kind === "open_top" && (
          <rect x={X((d.L - d.roofL) / 2)} y={Y((d.W - d.roofW) / 2)} width={d.roofL * s} height={d.roofW * s} fill="none" stroke="#0b1f45" strokeOpacity={0.45} strokeDasharray="5 4" aria-hidden />
        )}
        {fr ? (
          <>
            {/* End walls */}
            <line x1={X(0)} y1={Y(0)} x2={X(0)} y2={Y(d.W)} stroke="#46566f" strokeWidth={6} />
            <line x1={X(d.L)} y1={Y(0)} x2={X(d.L)} y2={Y(d.W)} stroke="#46566f" strokeWidth={6} />
            <text x={X(d.L) + 16} y={Y(d.W / 2)} textAnchor="middle" transform={`rotate(90 ${X(d.L) + 16} ${Y(d.W / 2)})`} className="fill-current text-[11px] text-muted">
              REAR END
            </text>
          </>
        ) : (
          <>
            {/* Doors */}
            <line x1={X(d.L)} y1={Y(0)} x2={X(d.L)} y2={Y(d.W)} stroke="#2864ff" strokeWidth={5} />
            <text x={X(d.L) + 16} y={Y(d.W / 2)} textAnchor="middle" transform={`rotate(90 ${X(d.L) + 16} ${Y(d.W / 2)})`} className="fill-current text-[11px] font-semibold text-accent">
              DOORS
            </text>
          </>
        )}
        <text x={X(0) - 14} y={Y(d.W / 2)} textAnchor="middle" transform={`rotate(-90 ${X(0) - 14} ${Y(d.W / 2)})`} className="fill-current text-[11px] text-muted">
          {fr ? "FRONT END" : "FRONT WALL"}
        </text>
        <text x={X(d.L / 2)} y={PAD.top - 9} textAnchor="middle" className="fill-current text-[11px] text-muted">
          Right side (seen from the {fr ? "rear end" : "doors"})
        </text>
        <text x={X(d.L / 2)} y={Y(d.W) + ov * s + 15} textAnchor="middle" className="fill-current text-[11px] text-muted">
          Left side
        </text>
        {/* Scale bar */}
        <g transform={`translate(${X(0)} ${Y(d.W) + ov * s + 28})`}>
          <line x1={0} x2={scaleBarMm * s} y1={0} y2={0} stroke="#52514e" strokeWidth={1.5} />
          <line x1={0} x2={0} y1={-3} y2={3} stroke="#52514e" />
          <line x1={scaleBarMm * s} x2={scaleBarMm * s} y1={-3} y2={3} stroke="#52514e" />
          <text x={scaleBarMm * s + 6} y={4} className="fill-current text-[10px] text-muted">
            {scaleBarMm / 1000} m
          </text>
        </g>

        {/* Ghost outlines of every stack when a layer or filter hides some */}
        {(layer !== "all" || hidden.size > 0) &&
          stacks.map((st) => <rect key={`g${st.id}`} x={X(st.x) + 0.5} y={Y(st.y) + 0.5} width={Math.max(0, st.lx * s - 1)} height={Math.max(0, st.ly * s - 1)} fill="none" stroke="#c3c2b7" strokeWidth={1} />)}

        <g key={result.generatedAt}>
          {visible.map((st, i) => {
            const style = cargoStyle(st.cargoIndex);
            const w = st.lx * s;
            const h = st.ly * s;
            const inset = w > 6 && h > 6 ? 1 : 0; // 2 px surface gap between neighbours
            const isSel = selected === st.id;
            const count = layer === "all" ? st.units : 1;
            const label = `${style.number}${count > 1 ? ` ×${count}` : ""}`;
            const showName = w > st.name.length * 6.2 + 34 && h > 30;
            return (
              <g
                key={st.id}
                className="ciq-drop cursor-pointer outline-none"
                style={{ animationDelay: `${Math.min(i * 14, 1600)}ms` }}
                tabIndex={focusable ? 0 : -1}
                role="button"
                aria-label={`${st.name}, stack ${st.id}, ${st.units} unit${st.units === 1 ? "" : "s"}, ${fmt.cm(st.x)} from the front wall`}
                aria-pressed={isSel}
                onClick={() => onSelect(isSel ? null : st.id)}
                onKeyDown={(e) => onKey(e, st)}
                onFocus={(e) => {
                  const r = (e.currentTarget as SVGGElement).getBoundingClientRect();
                  tooltipFor(st, r.left + r.width / 2, r.top + r.height);
                }}
                onBlur={() => setHover(null)}
                onPointerMove={(e) => tooltipFor(st, e.clientX, e.clientY)}
              >
                <rect x={X(st.x) + inset} y={Y(st.y) + inset} width={Math.max(1, w - inset * 2)} height={Math.max(1, h - inset * 2)} rx={Math.min(3, w / 6)} fill={style.fill} />
                {style.pattern !== "none" && (
                  <rect x={X(st.x) + inset} y={Y(st.y) + inset} width={Math.max(1, w - inset * 2)} height={Math.max(1, h - inset * 2)} rx={Math.min(3, w / 6)} fill={`url(#ciq-${style.pattern})`} />
                )}
                {(st.y < 0 || st.y + st.ly > d.W) && (
                  <rect x={X(st.x) + 1} y={Y(st.y) + 1} width={Math.max(1, w - 2)} height={Math.max(1, h - 2)} fill="none" stroke="#d48a00" strokeWidth={2} strokeDasharray="4 3" aria-hidden />
                )}
                {isSel && <rect x={X(st.x) + 1} y={Y(st.y) + 1} width={Math.max(1, w - 2)} height={Math.max(1, h - 2)} fill="none" stroke="#081427" strokeWidth={2.5} />}
                {w >= 18 && h >= 13 && (
                  <text x={X(st.x) + w / 2} y={Y(st.y) + h / 2 + (showName ? -2 : 3.5)} textAnchor="middle" fill={style.ink} className="pointer-events-none text-[10px] font-semibold">
                    {label}
                  </text>
                )}
                {showName && (
                  <text x={X(st.x) + w / 2} y={Y(st.y) + h / 2 + 10} textAnchor="middle" fill={style.ink} className="pointer-events-none text-[9px]" opacity={0.9}>
                    {st.name}
                  </text>
                )}
                {st.rotated && w >= 26 && h >= 20 && (
                  <text x={X(st.x) + 4} y={Y(st.y) + 10} fill={style.ink} className="pointer-events-none text-[8px]" aria-hidden>
                    ↻
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Weight overlay: thirds and centre of mass */}
        {showWeight && (
          <g aria-hidden className="pointer-events-none">
            {[1, 2].map((k) => (
              <line key={k} x1={X((d.L * k) / 3)} x2={X((d.L * k) / 3)} y1={Y(0)} y2={Y(d.W)} stroke="#081427" strokeOpacity={0.55} strokeWidth={1.5} />
            ))}
            {result.weight.zones.map((z, k) => {
              const label = `${z.label} · ${fmt.pct(z.pct)}`;
              const cx = X((d.L * (k + 0.5)) / 3);
              const w = label.length * 5.6 + 12;
              return (
                <g key={z.id}>
                  <rect x={cx - w / 2} y={Y(0) + 4} width={w} height={16} rx={8} fill="#ffffff" fillOpacity={0.94} stroke="#081427" strokeOpacity={0.25} />
                  <text x={cx} y={Y(0) + 15.5} textAnchor="middle" className="fill-current text-[10px] font-semibold text-fg">
                    {label}
                  </text>
                </g>
              );
            })}
            {result.weight.com && (
              <g transform={`translate(${X(result.weight.com.x)} ${Y(result.weight.com.y)})`}>
                <circle r={9} fill="#ffffff" stroke="#081427" strokeWidth={2} />
                <line x1={-13} x2={13} y1={0} y2={0} stroke="#081427" strokeWidth={1.5} />
                <line x1={0} x2={0} y1={-13} y2={13} stroke="#081427" strokeWidth={1.5} />
              </g>
            )}
          </g>
        )}
      </svg>

      {width > avail + 2 && (
        <p className="sticky left-0 px-3 pb-2 text-[11px] text-muted" aria-hidden>
          Scroll sideways to see the whole container →
        </p>
      )}
      {hover && (
        <div role="status" className="pointer-events-none absolute z-10 w-60 rounded-xl border border-line bg-white p-3 text-xs shadow-lg" style={{ left: Math.min(hover.x + 12, Math.max(8, width - 250)), top: Math.min(hover.y + 12, height - 10) }}>
          <p className="font-semibold text-fg">
            {cargoStyle(hover.stack.cargoIndex).number}. {hover.stack.name}
          </p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-body">
            <dt className="text-muted">Stack</dt>
            <dd>
              #{hover.stack.id} · {hover.stack.units} unit{hover.stack.units === 1 ? "" : "s"}
            </dd>
            <dt className="text-muted">Position</dt>
            <dd>
              {fmt.cm(hover.stack.x)} from front, {fmt.cm(hover.stack.y)} from right
            </dd>
            <dt className="text-muted">Footprint</dt>
            <dd>
              {fmt.cm(hover.stack.lx)} × {fmt.cm(hover.stack.ly)}
              {hover.stack.rotated ? " (turned 90°)" : ""}
            </dd>
            <dt className="text-muted">Height</dt>
            <dd>{fmt.cm(hover.stack.units * hover.stack.unitHeight)}</dd>
            <dt className="text-muted">Weight</dt>
            <dd>{fmt.kg(hover.stack.units * hover.stack.unitWeight)}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}
