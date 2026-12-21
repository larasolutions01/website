"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Box, CheckCircle2, CircleSlash, Download, FileText, Info, Layers, Map as MapIcon, Minus, Pencil, Plus, RotateCcw, Scale, TriangleAlert, XCircle } from "lucide-react";
import { assumptionsFor, FIT_STATUS_TEXT, type PlanResult, type Recommendation } from "@/lib/container-iq/plan";
import { containerName, kindOf, KIND_INFO } from "@/lib/container-iq/containers";
import { LOADING_GUIDE, ROUTE_TEXT } from "@/lib/container-iq/guide";
import type { Indicators } from "@/lib/container-iq/weight";
import { UNPLACED_LABEL } from "@/lib/container-iq/report-pdf";
import { cn } from "@/lib/utils";
import { LoadDiagram, type LayerView } from "./LoadDiagram";
import { KindIcon } from "./KindIcon";
import { WeightPanel } from "./WeightPanel";
import { cargoStyle, fmt } from "./viz";

type Tab = "overview" | "layout" | "weight" | "guide";
type Mode = "3d" | "top";

// three.js loads only when a plan is shown.
const LoadView3D = dynamic(() => import("./LoadView3D").then((m) => m.LoadView3D), {
  ssr: false,
  loading: () => (
    <div className="flex h-[19.5rem] items-center justify-center rounded-xl border border-line bg-gradient-to-b from-[#f8faff] to-[#e8eef8] text-sm text-muted sm:h-[26.5rem] lg:h-[30.5rem]">
      Loading 3D view…
    </div>
  ),
});

const STATUS_STYLE = {
  fits: { icon: CheckCircle2, cls: "border-[#0ca30c]/40 bg-[#0ca30c]/[0.07] text-[#075f07]" },
  partial: { icon: AlertTriangle, cls: "border-[#fab219]/60 bg-[#fab219]/[0.12] text-[#6b4a00]" },
  does_not_fit: { icon: XCircle, cls: "border-[#d03b3b]/40 bg-[#d03b3b]/[0.07] text-[#8f2020]" },
  no_arrangement: { icon: CircleSlash, cls: "border-[#d03b3b]/40 bg-[#d03b3b]/[0.07] text-[#8f2020]" },
} as const;

export function ResultsPanel({
  result,
  stale,
  pdfBusy,
  pdfError,
  onDownloadPdf,
  onDownloadCsv,
  onIndicators,
  onRecommendation,
  onEdit,
  onReset,
  embedded,
}: {
  result: PlanResult;
  stale: boolean;
  pdfBusy: boolean;
  pdfError: string;
  onDownloadPdf: () => void;
  onDownloadCsv: () => void;
  onIndicators: (i: Indicators) => void;
  onRecommendation: (r: Recommendation) => void;
  onEdit: () => void;
  onReset: () => void;
  /** Shown inside the container-mix view: a heading for this container instead of the page-level header, buttons and notices. */
  embedded?: { title: string; id: string };
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [layer, setLayer] = useState<LayerView>("all");
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<Mode>("3d");
  const [webgl, setWebgl] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const r = result;
  const is3d = mode === "3d" && webgl;
  const maxLayer = useMemo(() => r.pack.stacks.reduce((m, s) => Math.max(m, s.units), 1), [r]);
  const placedBy = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of r.pack.placements) m.set(p.cargoIndex, (m.get(p.cargoIndex) ?? 0) + 1);
    return m;
  }, [r]);
  const sel = selected !== null ? r.pack.stacks.find((s) => s.id === selected) ?? null : null;
  const status = STATUS_STYLE[r.status];
  const kind = kindOf(r.container);
  const fr = kind === "flat_rack";
  const ends = fr ? "front end on the left, rear end on the right" : kind === "open_top" ? "front wall on the left, open doors on the right, roof open" : "front wall on the left, open doors on the right";

  const kpis = [
    { label: "Total cargo", value: `${fmt.int(r.totals.units)} units`, sub: fmt.cbm(r.totals.cbm) },
    { label: "Total weight", value: fmt.kg(r.totals.weight), sub: `Max payload ${fmt.kg(r.container.maxPayload)}`, warn: r.totals.weight > r.container.maxPayload },
    { label: "Container utilization", value: `${fmt.pct(r.actualUtilization)} placed`, sub: `${fmt.pct(r.theoreticalUtilization)} theoretical (all cargo)` },
    { label: "Cargo placement", value: `${fmt.int(r.placedUnits)} loaded`, sub: `${fmt.int(r.unplacedUnits)} unplaced`, warn: r.unplacedUnits > 0 },
  ];

  return (
    <section id={embedded ? embedded.id : "ciq-results"} aria-labelledby={embedded ? `${embedded.id}-title` : "ciq-results-title"} className="scroll-mt-28">
      {embedded ? (
        <h3 id={`${embedded.id}-title`} className="font-display text-xl font-semibold text-fg">
          {embedded.title}
        </h3>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">Step 3</p>
              <h2 id="ciq-results-title" className="mt-1 font-display text-2xl font-semibold text-fg">
                Your loading plan
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onDownloadPdf} disabled={pdfBusy || stale} className="inline-flex items-center gap-1.5 rounded-full bg-electric px-4 py-2 text-sm font-semibold text-white hover:bg-electric-deep disabled:opacity-60">
                <FileText aria-hidden className="size-4" /> {pdfBusy ? "Preparing PDF…" : "Download Loading Report"}
              </button>
              <button type="button" onClick={onDownloadCsv} disabled={stale} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-semibold text-fg hover:border-electric disabled:opacity-60">
                <Download aria-hidden className="size-4" /> CSV
              </button>
              <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-semibold text-fg hover:border-electric">
                <Pencil aria-hidden className="size-4" /> Edit cargo
              </button>
              <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-semibold text-body hover:border-danger hover:text-danger">
                <RotateCcw aria-hidden className="size-4" /> Reset
              </button>
            </div>
          </div>
          {pdfError && <p className="mt-2 text-sm text-danger">{pdfError}</p>}
          {stale && (
            <p role="status" className="mt-3 flex items-center gap-2 rounded-xl border border-[#fab219]/60 bg-[#fab219]/[0.12] px-4 py-2.5 text-sm text-[#6b4a00]">
              <Info aria-hidden className="size-4 shrink-0" /> Your inputs changed — press <strong>Generate My Loading Plan</strong> again to update this plan and its report.
            </p>
          )}
        </>
      )}

      <div className={cn("mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4", stale && "opacity-60")}>
        {kpis.map((k) => (
          <div key={k.label} className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs text-muted">{k.label}</p>
            <p className="mt-1 font-display text-xl font-semibold text-fg sm:text-2xl">{k.value}</p>
            <p className={cn("mt-0.5 flex items-center gap-1 text-xs", k.warn ? "font-medium text-[#8f2020]" : "text-muted")}>
              {k.warn && <AlertTriangle aria-hidden className="size-3.5" />}
              {k.sub}
            </p>
          </div>
        ))}
      </div>

      <p className={cn("mt-3 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold", status.cls)} role="status">
        <status.icon aria-hidden className="size-5 shrink-0" /> {FIT_STATUS_TEXT[r.status]}
        <span className="font-normal opacity-80">
          · {fmt.int(r.placedUnits)} of {fmt.int(r.totals.units)} units placed in a {r.presetId === "custom" ? containerName(r.presetId, r.container).toLowerCase() : containerName(r.presetId, r.container, true)}
          {r.presetId === "custom" ? "" : kind === "dry" ? " container" : ""}
        </span>
      </p>
      {r.oog && (
        <div role="status" className="mt-2 flex items-start gap-2 rounded-xl border border-[#f0a500]/60 bg-[#f0a500]/[0.1] px-4 py-3 text-sm text-[#6b4a00]">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong>Out of gauge:</strong>{" "}
            {[r.oog.overHeight > 0 ? `${fmt.cm(r.oog.overHeight)} above the ${fr ? "end walls" : "walls"}` : "", r.oog.overhang > 0 ? `${fmt.cm(r.oog.overhang)} overhang on each side of the deck` : ""].filter(Boolean).join(" · ")}
            {r.oog.overWidth > 0 ? ` (${fmt.cm(r.oog.overWidth)} beyond the standard 2.44 m width each side)` : ""}. Book it as out-of-gauge cargo — it needs carrier approval and special stowage, and usually costs extra.
          </p>
        </div>
      )}

      <div className={cn("mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]", stale && "opacity-60")}>
        {/* Left: diagram */}
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {webgl && (
              <div role="group" aria-label="Diagram type" className="inline-flex rounded-full border border-line-strong bg-white p-0.5">
                {(
                  [
                    ["3d", "3D view", Box],
                    ["top", "Top view (2D)", MapIcon],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={mode === id}
                    onClick={() => setMode(id)}
                    className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors", mode === id ? "bg-electric text-white" : "text-body hover:text-fg")}
                  >
                    <Icon aria-hidden className="size-3.5" /> {label}
                  </button>
                ))}
              </div>
            )}
            <label htmlFor="ciq-layer" className="flex items-center gap-1.5 text-xs font-medium text-body">
              <Layers aria-hidden className="size-4 text-muted" /> <span className="sr-only">Layers</span>
            </label>
            <select id="ciq-layer" value={String(layer)} onChange={(e) => setLayer(e.target.value === "all" ? "all" : Number(e.target.value))} className="rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-sm">
              <option value="all">{is3d ? "All layers" : "All layers (top view)"}</option>
              {Array.from({ length: maxLayer }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {is3d ? "Up to layer" : "Layer"} {i + 1} {i === 0 ? "(floor)" : ""}
                </option>
              ))}
            </select>
            <div className="ml-auto flex items-center gap-1">
              {!is3d && (
                <div className="flex items-center gap-1" role="group" aria-label="Zoom">
                  <button type="button" onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))} disabled={zoom <= 1} className="flex size-8 items-center justify-center rounded-lg border border-line-strong bg-white disabled:opacity-40" aria-label="Zoom out">
                    <Minus aria-hidden className="size-4" />
                  </button>
                  <span className="w-12 text-center text-xs tabular-nums text-muted">{Math.round(zoom * 100)}%</span>
                  <button type="button" onClick={() => setZoom((z) => Math.min(5, +(z + 0.5).toFixed(1)))} disabled={zoom >= 5} className="flex size-8 items-center justify-center rounded-lg border border-line-strong bg-white disabled:opacity-40" aria-label="Zoom in">
                    <Plus aria-hidden className="size-4" />
                  </button>
                </div>
              )}
              <button type="button" onClick={() => (setZoom(1), setSelected(null), setLayer("all"), setHidden(new Set()), setResetKey((k) => k + 1))} className="ml-1 rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-xs font-medium">
                Reset view
              </button>
            </div>
          </div>
          {is3d ? (
            <LoadView3D result={r} layer={layer} hidden={hidden} selected={selected} onSelect={(id) => (setSelected(id), id !== null && setTab("layout"))} showWeight={tab === "weight"} resetKey={resetKey} onUnavailable={() => setWebgl(false)} />
          ) : (
            <LoadDiagram result={r} layer={layer} hidden={hidden} selected={selected} onSelect={(id) => (setSelected(id), id !== null && setTab("layout"))} showWeight={tab === "weight"} zoom={zoom} />
          )}
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-body">Cargo (tap to show or hide)</legend>
            <ul className="flex flex-wrap gap-2">
              {r.items.map((c, i) => {
                if (!c.quantity) return null; // not in this container (multi-container plans keep the full cargo list)
                const st = cargoStyle(i);
                const off = hidden.has(i);
                return (
                  <li key={c.id}>
                    <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs", off ? "border-line text-muted line-through" : "border-line-strong text-fg")}>
                      <input
                        type="checkbox"
                        checked={!off}
                        onChange={() =>
                          setHidden((h) => {
                            const n = new Set(h);
                            if (n.has(i)) n.delete(i);
                            else n.add(i);
                            return n;
                          })
                        }
                        className="sr-only"
                      />
                      <span aria-hidden className="size-3 rounded-sm" style={{ background: st.fill, backgroundImage: st.pattern === "stripes" ? "repeating-linear-gradient(45deg,transparent 0 2px,rgba(255,255,255,.6) 2px 4px)" : st.pattern === "dots" ? "radial-gradient(rgba(255,255,255,.7) 1px,transparent 1.2px)" : undefined, backgroundSize: st.pattern === "dots" ? "4px 4px" : undefined }} />
                      {st.number}. {c.name} <span className="text-muted">({fmt.int(placedBy.get(i) ?? 0)}/{fmt.int(c.quantity)})</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
          {is3d ? (
            <p className="text-xs text-muted">
              Drawn to scale from the plan: {ends}.{r.oog ? " The amber outline marks the standard envelope; anything past it is out of gauge." : ""} Drag to rotate, right-drag or two fingers to pan, Ctrl + scroll or pinch to zoom. Hover or tap a box for its position; click to inspect its stack. Switch to the top view for numbered stacks.
            </p>
          ) : (
            <p className="text-xs text-muted">
              {fr ? "Front end on the left, rear end on the right; the dashed outline is the deck" : kind === "open_top" ? "Front wall on the left, doors on the right; the dashed rectangle is the roof opening" : "Front wall on the left, doors on the right"}, drawn to scale.{r.oog ? " Amber-dashed blocks overhang the deck." : ""} Numbers match the cargo list; “×5” means a stack of five. ↻ = turned 90°. Click a block to inspect it.
              {!webgl && " This browser can’t show the 3D view, so the top view is shown."}
            </p>
          )}
        </div>

        {/* Right: tabs */}
        <div className="min-w-0 rounded-2xl border border-line bg-white">
          <div role="tablist" aria-label="Plan details" className="flex border-b border-line">
            {(
              [
                ["overview", "Overview"],
                ["layout", "Cargo layout"],
                ["weight", "Weight"],
                ["guide", "Loading guide"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`ciq-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`ciq-panel-${id}`}
                onClick={() => setTab(id)}
                className={cn("flex-1 border-b-2 px-2 py-3 text-xs font-medium transition-colors sm:px-3 sm:text-sm", tab === id ? "border-electric text-fg" : "border-transparent text-muted hover:text-fg")}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`ciq-panel-${tab}`} aria-labelledby={`ciq-tab-${tab}`} className="max-h-[42rem] overflow-y-auto p-5">
            {tab === "overview" && <Overview r={r} onRecommendation={onRecommendation} />}
            {tab === "layout" && <LayoutTab r={r} sel={sel} placedBy={placedBy} onSelect={setSelected} />}
            {tab === "weight" && <WeightPanel key={r.generatedAt} result={r} onIndicators={onIndicators} />}
            {tab === "guide" && <GuideTab r={r} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function Overview({ r, onRecommendation }: { r: PlanResult; onRecommendation: (rec: Recommendation) => void }) {
  const rows: [string, string][] = [
    ["Total cargo units", fmt.int(r.totals.units)],
    ["Total cargo CBM", fmt.cbm(r.totals.cbm)],
    ["Total cargo weight", fmt.kg(r.totals.weight)],
    ["Container internal volume", fmt.cbm(r.internalCbm)],
    ["Maximum payload", fmt.kg(r.container.maxPayload)],
    ["Theoretical volume utilization", fmt.pct(r.theoreticalUtilization)],
    ["Units placed", fmt.int(r.placedUnits)],
    ["Units unplaced", fmt.int(r.unplacedUnits)],
    ["Actual loaded CBM", fmt.cbm(r.placedCbm)],
    ["Actual loaded utilization", fmt.pct(r.actualUtilization)],
    ["Placed cargo weight", fmt.kg(r.placedWeight)],
    ["Remaining volume (estimate)", fmt.cbm(r.remainingCbm)],
  ];
  return (
    <div className="space-y-6 text-sm">
      <dl className="divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-1.5">
            <dt className="text-body">{k}</dt>
            <dd className="font-medium tabular-nums text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">Theoretical utilization compares all cargo volume with the container; actual utilization counts only the units placed in this plan.</p>

      {r.pack.unplaced.length > 0 && (
        <section aria-labelledby="ciq-unplaced">
          <h3 id="ciq-unplaced" className="font-semibold text-fg">
            Unplaced cargo
          </h3>
          <ul className="mt-2 space-y-1.5">
            {r.pack.unplaced.map((u) => (
              <li key={`${u.cargoId}-${u.reason}`} className="flex items-start gap-2 text-body">
                <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-sm" style={{ background: cargoStyle(u.cargoIndex).fill }} />
                <span>
                  <strong className="text-fg">{fmt.int(u.count)}</strong> × {u.name} — {UNPLACED_LABEL[u.reason]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="ciq-warn">
        <h3 id="ciq-warn" className="font-semibold text-fg">
          Warnings
        </h3>
        {r.warnings.length ? (
          <ul className="mt-2 space-y-2">
            {r.warnings.map((w) => (
              <li key={w.text} className="flex items-start gap-2 text-body">
                {w.level === "warning" ? <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-[#a86a00]" /> : <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />}
                <span>
                  <span className="sr-only">{w.level === "warning" ? "Warning: " : "Note: "}</span>
                  {w.text}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-body">No warnings for this plan.</p>
        )}
      </section>

      {r.recommendations.length > 0 && (
        <section aria-labelledby="ciq-recs">
          <h3 id="ciq-recs" className="font-semibold text-fg">
            Recommendations
          </h3>
          <ul className="mt-2 space-y-2">
            {r.recommendations.map((rec) => (
              <li key={rec.text} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
                <span className="flex items-start gap-2">
                  <Scale aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  {rec.text}
                </span>
                {rec.action && (
                  <button type="button" onClick={() => onRecommendation(rec)} className="rounded-full border border-electric/50 px-3 py-1 text-xs font-semibold text-electric hover:bg-electric/10">
                    {rec.action.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="rounded-xl border border-line p-4">
        <summary className="cursor-pointer font-semibold text-fg">How this plan was chosen</summary>
        <p className="mt-2 text-xs text-muted">ContainerIQ tries four loading strategies and keeps the one that places the most cargo volume, then the most units, then uses the least container length.</p>
        <ul className="mt-2 space-y-1 text-xs text-body">
          {r.strategies.map((s) => (
            <li key={s.id} className={cn(s.chosen && "font-semibold text-fg")}>
              {s.chosen ? "✓ " : ""}
              {s.label}: {fmt.int(s.placedUnits)} units, {fmt.cbm(s.placedCbm)}, {fmt.int(s.usedLengthCm)} cm used
            </li>
          ))}
        </ul>
      </details>
      <details className="rounded-xl border border-line p-4">
        <summary className="cursor-pointer font-semibold text-fg">Assumptions and limitations</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-body">
          {assumptionsFor(r.container).map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function LayoutTab({ r, sel, placedBy, onSelect }: { r: PlanResult; sel: PlanResult["pack"]["stacks"][number] | null; placedBy: Map<number, number>; onSelect: (id: number | null) => void }) {
  return (
    <div className="space-y-6 text-sm">
      <section aria-labelledby="ciq-sel" aria-live="polite">
        <h3 id="ciq-sel" className="font-semibold text-fg">
          Selected cargo
        </h3>
        {sel ? (
          <div className="mt-2 rounded-xl bg-section-tint p-4">
            <p className="flex items-center gap-2 font-semibold text-fg">
              <span aria-hidden className="size-3 rounded-sm" style={{ background: cargoStyle(sel.cargoIndex).fill }} />
              {cargoStyle(sel.cargoIndex).number}. {sel.name} — stack #{sel.id}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <dt className="text-muted">From {kindOf(r.container) === "flat_rack" ? "front end" : "front wall"} (x)</dt>
              <dd className="text-fg">{fmt.cm(sel.x)}</dd>
              <dt className="text-muted">From right wall (y)</dt>
              <dd className="text-fg">{fmt.cm(sel.y)}</dd>
              <dt className="text-muted">Footprint</dt>
              <dd className="text-fg">
                {fmt.cm(sel.lx)} × {fmt.cm(sel.ly)}
              </dd>
              <dt className="text-muted">Orientation</dt>
              <dd className="text-fg">{sel.rotated ? "Turned 90° (width along the container)" : "As entered (length along the container)"}</dd>
              <dt className="text-muted">Units / layers</dt>
              <dd className="text-fg">
                {sel.units} unit{sel.units === 1 ? "" : "s"}, {fmt.cm(sel.units * sel.unitHeight)} high
              </dd>
              <dt className="text-muted">Weight</dt>
              <dd className="text-fg">
                {fmt.kg(sel.units * sel.unitWeight)} ({fmt.kg(sel.unitWeight)} each)
              </dd>
              <dt className="text-muted">Loading order</dt>
              <dd className="text-fg">{sel.units > 1 ? `#${sel.firstSequence}–#${sel.firstSequence + sel.units - 1}` : `#${sel.firstSequence}`}</dd>
            </dl>
            <button type="button" onClick={() => onSelect(null)} className="mt-3 text-xs font-semibold text-accent hover:underline">
              Clear selection
            </button>
          </div>
        ) : (
          <p className="mt-2 text-body">Click or tap a block in the diagram to see its exact position, size and loading order.</p>
        )}
      </section>

      <section aria-labelledby="ciq-types">
        <h3 id="ciq-types" className="font-semibold text-fg">
          By cargo type
        </h3>
        <ul className="mt-2 space-y-2">
          {r.items.map((c, i) => {
            if (!c.quantity) return null;
            const rule = r.stackRules[i]!;
            return (
              <li key={c.id} className="flex items-start gap-2 text-body">
                <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-sm" style={{ background: cargoStyle(i).fill }} />
                <span>
                  <strong className="text-fg">
                    {i + 1}. {c.name}
                  </strong>{" "}
                  — {fmt.int(placedBy.get(i) ?? 0)} of {fmt.int(c.quantity)} placed ·{" "}
                  {c.stackable ? `stacks up to ${rule.perStack}${rule.limitedBy === "top_load" ? " (top-load limit)" : rule.limitedBy === "height" ? " (container height)" : ""}` : "not stacked"} · rotation {c.rotate ? "allowed" : "off"}
                  {r.routes[i] && <span className="mt-0.5 block text-xs text-muted">Loading: {ROUTE_TEXT[r.routes[i]!]}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <details>
        <summary className="cursor-pointer font-semibold text-fg">Stack positions & loading order ({fmt.int(r.pack.stacks.length)} stacks)</summary>
        <div className="mt-2 max-h-80 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-section-tint text-muted">
              <tr>
                <th className="px-2 py-1.5">Stack</th>
                <th className="px-2 py-1.5">Cargo</th>
                <th className="px-2 py-1.5 text-right">x (cm)</th>
                <th className="px-2 py-1.5 text-right">y (cm)</th>
                <th className="px-2 py-1.5 text-right">Layers</th>
                <th className="px-2 py-1.5 text-right">Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.pack.stacks.map((s) => (
                <tr key={s.id} className="cursor-pointer hover:bg-section-tint" onClick={() => onSelect(s.id)}>
                  <td className="px-2 py-1">#{s.id}</td>
                  <td className="px-2 py-1">
                    {s.cargoIndex + 1}. {s.name}
                    {s.rotated ? " ↻" : ""}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{(s.x / 10).toFixed(1)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{(s.y / 10).toFixed(1)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{s.units}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{s.units > 1 ? `${s.firstSequence}–${s.firstSequence + s.units - 1}` : s.firstSequence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function GuideTab({ r }: { r: PlanResult }) {
  const kind = kindOf(r.container);
  const info = KIND_INFO[kind];
  const first = r.pack.stacks.slice(0, 5);
  const routes = r.items.map((c, i) => ({ c, i, route: r.routes[i] })).filter((x) => x.route);
  return (
    <div className="space-y-6 text-sm">
      <section aria-labelledby="ciq-g-type" className="flex items-start gap-3 rounded-xl bg-section-tint p-4">
        <KindIcon kind={kind} className="mt-0.5 h-8 w-14 shrink-0 text-electric" />
        <div>
          <h3 id="ciq-g-type" className="font-semibold text-fg">
            {containerName(r.presetId, r.container)}
          </h3>
          <p className="mt-1 text-body">{info.summary}</p>
          <p className="mt-1 text-body">
            <span className="font-medium text-fg">Loaded:</span> {info.loading}
          </p>
        </div>
      </section>

      <section aria-labelledby="ciq-g-steps">
        <h3 id="ciq-g-steps" className="font-semibold text-fg">
          Step by step
        </h3>
        <ol className="mt-2 space-y-2.5">
          {LOADING_GUIDE[kind].map((step, n) => (
            <li key={n} className="flex gap-3 text-body">
              <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-electric/10 text-xs font-semibold text-electric">
                {n + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {routes.length > 0 && (
        <section aria-labelledby="ciq-g-routes">
          <h3 id="ciq-g-routes" className="font-semibold text-fg">
            How each cargo goes in
          </h3>
          <ul className="mt-2 space-y-1.5">
            {routes.map(({ c, i, route }) => (
              <li key={c.id} className="flex items-start gap-2 text-body">
                <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-sm" style={{ background: cargoStyle(i).fill }} />
                <span>
                  <strong className="text-fg">
                    {i + 1}. {c.name}
                  </strong>{" "}
                  — {ROUTE_TEXT[route!]}
                  {r.oog?.items.find((o) => o.cargoIndex === i) && <span className="ml-1 rounded-full bg-[#f0a500]/20 px-2 py-0.5 text-[11px] font-semibold text-[#8a5a00]">Out of gauge</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {first.length > 0 && (
        <section aria-labelledby="ciq-g-order">
          <h3 id="ciq-g-order" className="font-semibold text-fg">
            Load order (first {first.length} of {fmt.int(r.pack.stacks.length)} stacks)
          </h3>
          <ol className="mt-2 space-y-1 text-body">
            {first.map((s) => (
              <li key={s.id}>
                #{s.firstSequence}
                {s.units > 1 ? `–${s.firstSequence + s.units - 1}` : ""}: {s.name} at {fmt.cm(s.x)} from the {kind === "flat_rack" ? "front end" : "front wall"}, {s.y < 0 ? "centred across the deck" : `${fmt.cm(s.y)} from the right`}
              </li>
            ))}
          </ol>
          <p className="mt-1 text-xs text-muted">The full order is in the Cargo layout tab, the CSV and the PDF report. Press “Replay loading” on the 3D view to watch it.</p>
        </section>
      )}

      <p className="rounded-xl border border-line p-3 text-xs text-muted">
        General good practice, not a certified loading or cargo-securing plan. Lashing ratings and limits vary by container — check the markings on yours and follow the carrier&apos;s rules.
      </p>
    </div>
  );
}
