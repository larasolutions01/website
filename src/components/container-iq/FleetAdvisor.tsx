"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileText, Info, Loader2, Pencil, RefreshCw, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { DRY_TYPES, money, type AdviceResult, type AdviceSettings, type DryTypeId, type FleetOption, type FleetPresetId } from "@/lib/container-iq/advisor";
import { adviceSummary, type AdviceExplanation } from "@/lib/container-iq/advise-ai";
import { getPreset, kindOf } from "@/lib/container-iq/containers";
import type { Indicators } from "@/lib/container-iq/weight";
import { cn } from "@/lib/utils";
import { inputClass } from "./inputs";
import { ResultsPanel } from "./ResultsPanel";
import { fmt } from "./viz";

export const CURRENCIES = ["USD", "INR", "EUR", "GBP", "AED", "SGD"] as const;

const TAG_TEXT: Record<FleetOption["tag"], string> = {
  recommended: "Recommended",
  fewest: "Fewest containers",
  single: "One container type",
  alternative: "Another option",
};

const short = (id: FleetPresetId) => getPreset(id).shortName;
/** "One container type" only means the closed containers when an open top or flat rack is also needed. */
const tagText = (o: FleetOption) => (o.tag === "single" && o.containers.some((c) => c.special) ? "One closed-container type" : TAG_TEXT[o.tag]);

/** Containers drawn to scale (20 ft = 1 TEU wide), filled to how full each one is. */
function FleetStrip({ option, selected, onPick }: { option: FleetOption; selected?: number; onPick?: (k: number) => void }) {
  return (
    <ul className="flex flex-wrap items-end gap-1.5" aria-label={`Containers in ${option.label}`}>
      {option.containers.map((c, k) => {
        const pct = Math.min(100, Math.max(0, c.plan.actualUtilization));
        const kind = kindOf(c.spec);
        const title = `Container ${k + 1}: ${short(c.presetId)}, ${Math.round(pct)}% full`;
        const box = (
          <span
            className={cn(
              "relative block overflow-hidden rounded-[4px] border-2",
              c.presetId.startsWith("40") ? "w-14" : "w-7",
              c.presetId === "40hc" ? "h-7" : "h-6",
              kind === "dry" ? "border-[#1d3f8f] bg-[#eef3fd]" : "border-dashed border-[#c98a00] bg-[#fff6e0]",
              kind === "flat_rack" && "border-t-0",
              selected === k && "ring-2 ring-electric ring-offset-1",
            )}
          >
            <span aria-hidden className={cn("absolute inset-y-0 left-0", kind === "dry" ? "bg-[#2864ff]/70" : "bg-[#f0a500]/70")} style={{ width: `${pct}%` }} />
            <span className="relative block text-center text-[10px] font-bold leading-[1.25rem] text-[#081427]">{k + 1}</span>
          </span>
        );
        return (
          <li key={k} title={title}>
            {onPick ? (
              <button type="button" onClick={() => onPick(k)} aria-label={title} aria-pressed={selected === k} className="block rounded-[5px]">
                {box}
              </button>
            ) : (
              <span role="img" aria-label={title}>
                {box}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function OptionCard({ option, currency, active, onShow }: { option: FleetOption; currency?: string; active: boolean; onShow: () => void }) {
  const best = option.tag === "recommended";
  return (
    <article className={cn("flex flex-col rounded-2xl border bg-white p-4 sm:p-5", active ? "border-electric shadow-[0_0_0_1px_var(--color-electric)]" : "border-line")}>
      <p className={cn("inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold", best ? "bg-[#0ca30c]/10 text-[#075f07]" : "bg-section-tint text-body")}>
        {best && <CheckCircle2 aria-hidden className="size-3.5" />}
        {tagText(option)}
      </p>
      <h3 className="mt-2 font-display text-lg font-semibold text-fg">{option.label}</h3>
      <div className="mt-3">
        <FleetStrip option={option} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        <div>
          <dt className="text-muted">Containers</dt>
          <dd className="font-semibold text-fg">
            {option.containerCount} · {option.teu} TEU
          </dd>
        </div>
        <div>
          <dt className="text-muted">Space used</dt>
          <dd className="font-semibold text-fg">{fmt.pct(option.utilization)}</dd>
        </div>
        <div>
          <dt className="text-muted">Weight / payload</dt>
          <dd className="font-semibold text-fg">
            {fmt.int(option.weight)} / {fmt.int(option.payload)} kg
          </dd>
        </div>
        <div>
          <dt className="text-muted">At your rates</dt>
          <dd className="font-semibold text-fg">{option.cost !== null ? money(option.cost, currency) : <span className="font-normal text-muted">add rates</span>}</dd>
        </div>
      </dl>
      <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-body">
        {option.reasons.map((r) => (
          <li key={r} className="flex gap-1.5">
            <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-muted" />
            {r}
          </li>
        ))}
      </ul>
      <div className="mt-auto pt-4">
        <button
          type="button"
          onClick={onShow}
          aria-pressed={active}
          className={cn("w-full rounded-full px-4 py-2 text-sm font-semibold", active ? "bg-electric text-white" : "border border-line-strong bg-white text-fg hover:border-electric")}
        >
          {active ? "Showing this option" : "Show this option"}
        </button>
      </div>
    </article>
  );
}

/** Optional plain-language explanation from Gemini — explains the computed options, never changes them. */
function AiExplain({ advice }: { advice: AdviceResult }) {
  const [state, setState] = useState<{ phase: "idle" | "loading" | "done" | "error"; data?: AdviceExplanation; error?: string }>({ phase: "idle" });
  const ask = async () => {
    setState({ phase: "loading" });
    try {
      const res = await fetch("/api/container-iq/advise", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ summary: adviceSummary(advice), website: "" }) });
      const json = (await res.json().catch(() => ({}))) as Partial<AdviceExplanation> & { error?: string };
      if (!res.ok || !json.headline || !Array.isArray(json.points)) throw new Error(json.error || "The AI couldn't explain this result. Please try again.");
      setState({ phase: "done", data: { headline: json.headline, points: json.points, tip: json.tip } });
    } catch (e) {
      setState({ phase: "error", error: e instanceof Error ? e.message : "The AI couldn't explain this result. Please try again." });
    }
  };
  return (
    <div className="rounded-2xl border border-[#c9d6f5] bg-gradient-to-br from-[#f4f7ff] to-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 font-semibold text-fg">
            <Sparkles aria-hidden className="size-4 text-electric" /> Explain these options
          </p>
          <p className="mt-0.5 text-xs text-muted">AI explains the trade-offs in plain language, using only the numbers above. It doesn&apos;t change the plan.</p>
        </div>
        {state.phase !== "done" && (
          <button type="button" onClick={ask} disabled={state.phase === "loading"} className="inline-flex items-center gap-1.5 rounded-full bg-electric px-4 py-2 text-sm font-semibold text-white hover:bg-electric-deep disabled:opacity-70">
            {state.phase === "loading" ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Sparkles aria-hidden className="size-4" />}
            {state.phase === "loading" ? "Thinking…" : "Explain with AI"}
          </button>
        )}
      </div>
      <div aria-live="polite">
        {state.phase === "error" && (
          <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-danger">
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {state.error}
          </p>
        )}
        {state.phase === "done" && state.data && (
          <div className="mt-3 text-sm text-body">
            <p className="font-semibold text-fg">{state.data.headline}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {state.data.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            {state.data.tip && (
              <p className="mt-2">
                <strong className="text-fg">Tip:</strong> {state.data.tip}
              </p>
            )}
            <p className="mt-3 text-[11px] text-muted">Written by AI (Google Gemini) from the calculated results. Check anything important with your forwarder.</p>
          </div>
        )}
      </div>
      {state.phase !== "done" && <p className="mt-3 text-[11px] text-muted">Sends these results (container mixes, cargo names, sizes and weights — not your files) to Google Gemini. Nothing is stored by LARA Solutions.</p>}
    </div>
  );
}

/** The ticked container types, maximum weight and the user's own rates. */
function AdviceSettingsForm({ settings, special, onChange, busy }: { settings: AdviceSettings; special: FleetPresetId[]; onChange: (s: AdviceSettings) => void; busy: boolean }) {
  const rateTypes: FleetPresetId[] = [...DRY_TYPES.filter((t) => settings.types.includes(t)), ...special];
  const toggle = (t: DryTypeId) => {
    const on = settings.types.includes(t);
    if (on && settings.types.length === 1) return; // keep at least one
    onChange({ ...settings, types: on ? settings.types.filter((x) => x !== t) : [...settings.types, t] });
  };
  const setRate = (id: FleetPresetId, v: number) => {
    const rates = { ...settings.rates };
    if (Number.isFinite(v) && v > 0) rates[id] = v;
    else delete rates[id];
    onChange({ ...settings, rates });
  };
  return (
    <details className="group rounded-2xl border border-line bg-white p-4 sm:p-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <span>
          <span className="font-semibold text-fg">Containers, weight limit and your rates</span>
          <span className="mt-0.5 block text-xs text-muted">
            {settings.types.map((t) => short(t)).join(", ")}
            {settings.payloadCap ? ` · max ${fmt.kg(settings.payloadCap)} each` : ""}
            {Object.keys(settings.rates ?? {}).length ? " · rates added" : " · add your freight rates to rank by cost"}
          </span>
        </span>
        <span aria-hidden className="text-sm text-electric group-open:hidden">Change</span>
      </summary>
      <div className="mt-4 grid gap-5 lg:grid-cols-3">
        <fieldset>
          <legend className="text-xs font-medium text-body">Container types to use</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {DRY_TYPES.map((t) => {
              const on = settings.types.includes(t);
              return (
                <label key={t} className={cn("inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium", on ? "border-electric bg-electric/[0.06] text-fg" : "border-line-strong text-body")}>
                  <input type="checkbox" checked={on} onChange={() => toggle(t)} className="size-3.5 accent-electric" />
                  {short(t)}
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-muted">Open Top and Flat Rack are added automatically for cargo too tall or wide for these.</p>
        </fieldset>
        <div>
          <label htmlFor="ciq-cap" className="text-xs font-medium text-body">
            Maximum cargo weight per container <span className="font-normal text-muted">(kg, optional)</span>
          </label>
          <input
            id="ciq-cap"
            type="number"
            inputMode="decimal"
            min={0}
            placeholder="Container payload"
            value={settings.payloadCap ?? ""}
            onChange={(e) => onChange({ ...settings, payloadCap: e.target.value === "" || Number(e.target.value) <= 0 ? undefined : Number(e.target.value) })}
            className={cn(inputClass, "mt-1 border-line-strong tabular-nums")}
          />
          <p className="mt-2 text-[11px] leading-snug text-muted">Use it for road, rail or carrier weight limits on your route.</p>
        </div>
        <fieldset>
          <legend className="flex w-full items-center justify-between gap-2 text-xs font-medium text-body">
            <span>
              Your freight rate per container <span className="font-normal text-muted">(optional)</span>
            </span>
            <select aria-label="Currency" value={settings.currency ?? "USD"} onChange={(e) => onChange({ ...settings, currency: e.target.value })} className="rounded-md border border-line-strong bg-white px-1.5 py-0.5 text-xs">
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {rateTypes.map((id) => (
              <label key={id} className="text-[11px] text-muted">
                {short(id)}
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  placeholder="Rate"
                  value={settings.rates?.[id] ?? ""}
                  onChange={(e) => setRate(id, e.target.value === "" ? NaN : Number(e.target.value))}
                  className={cn(inputClass, "mt-0.5 border-line-strong py-1.5 tabular-nums")}
                />
              </label>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-muted">From your forwarder&apos;s quote. We don&apos;t guess prices: without rates, options are ranked by container space (TEU).</p>
        </fieldset>
      </div>
      <p role="status" className="mt-4 flex items-center justify-end gap-1.5 text-xs text-muted">
        {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin text-electric" /> : <RefreshCw aria-hidden className="size-3.5" />}
        {busy ? "Updating the plan…" : "Changes update the plan automatically."}
      </p>
    </details>
  );
}

/**
 * Step 3 (container mix): the recommended containers, alternatives, tips, an
 * optional AI explanation, and the full loading plan of every container.
 */
export function FleetAdvisor({
  advice,
  optionIdx,
  containerIdx,
  settings,
  busy,
  stale,
  pdfBusy,
  pdfError,
  onOption,
  onContainer,
  onSettings,
  onUpdate,
  onDownloadPdf,
  onDownloadCsv,
  onIndicators,
  onEdit,
  onReset,
}: {
  advice: AdviceResult;
  optionIdx: number;
  containerIdx: number;
  settings: AdviceSettings;
  busy: boolean;
  stale: boolean;
  pdfBusy: boolean;
  pdfError: string;
  onOption: (i: number) => void;
  onContainer: (k: number) => void;
  onSettings: (s: AdviceSettings) => void;
  onUpdate: () => void;
  onDownloadPdf: () => void;
  onDownloadCsv: () => void;
  onIndicators: (i: Indicators) => void;
  onEdit: () => void;
  onReset: () => void;
}) {
  const option = advice.options[optionIdx] ?? advice.options[0];
  const container = option?.containers[containerIdx] ?? option?.containers[0];
  const special = [...new Set(advice.options.flatMap((o) => o.containers.filter((c) => c.special).map((c) => c.presetId)))];

  return (
    <section id="ciq-advice" aria-labelledby="ciq-advice-title" className="scroll-mt-28 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">Step 3</p>
          <h2 id="ciq-advice-title" className="mt-1 font-display text-2xl font-semibold text-fg">
            The best containers for your cargo
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-body">
            We tried mixes of containers and packed your actual cargo into each one. {advice.costBasis === "rates" ? "Ranked by your own rates." : "Ranked by container space (TEU), then the fewest containers — add your rates to rank by cost."}
          </p>
        </div>
        {option && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onDownloadPdf} disabled={pdfBusy || stale} className="inline-flex items-center gap-1.5 rounded-full bg-electric px-4 py-2 text-sm font-semibold text-white hover:bg-electric-deep disabled:opacity-60">
              <FileText aria-hidden className="size-4" /> {pdfBusy ? "Preparing PDF…" : "Download report (all containers)"}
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
        )}
      </div>
      {pdfError && <p className="text-sm text-danger">{pdfError}</p>}
      {stale && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#fab219]/60 bg-[#fab219]/[0.12] px-4 py-2.5 text-sm text-[#6b4a00]">
          <span className="flex items-center gap-2">
            {busy ? <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" /> : <Info aria-hidden className="size-4 shrink-0" />}
            {busy ? "Updating the plan for your changes…" : "Your changes are applied automatically once every cargo line is complete."}
          </span>
          {!busy && (
            <button type="button" onClick={onUpdate} className="rounded-full border border-[#c98a00]/60 bg-white px-3 py-1 text-xs font-semibold text-[#6b4a00] hover:border-[#c98a00]">
              Update now
            </button>
          )}
        </div>
      )}

      <AdviceSettingsForm settings={settings} special={special} onChange={onSettings} busy={busy} />

      {advice.unplaceable.length > 0 && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/[0.06] px-4 py-3 text-sm text-fg">
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert aria-hidden className="size-4 shrink-0 text-danger" /> Not included — no container in the planner can take this cargo
          </p>
          <ul className="mt-1.5 space-y-1 pl-6">
            {advice.unplaceable.map((u) => (
              <li key={u.cargoIndex}>
                <strong>{u.name}</strong> ({fmt.int(u.units)} {u.units === 1 ? "unit" : "units"}): {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!option ? (
        <p className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-body">No container option could be worked out for this cargo. Check the sizes and weights, or ask our team for help.</p>
      ) : (
        <>
          <div className={cn("grid gap-4", advice.options.length === 1 ? "lg:grid-cols-[minmax(0,28rem)]" : advice.options.length === 2 ? "md:grid-cols-2" : "md:grid-cols-2 lg:grid-cols-3", stale && "opacity-60")}>
            {advice.options.map((o, i) => (
              <OptionCard key={o.id} option={o} currency={advice.settings.currency} active={o === option} onShow={() => onOption(i)} />
            ))}
          </div>
          {advice.options.length === 1 && (
            <p className="-mt-2 text-xs text-muted">
              Other mixes we tried {advice.costBasis === "rates" ? "cost at least as much at your rates" : "need at least as much container space"} and at least as many containers, so they aren&apos;t shown.
            </p>
          )}

          {advice.notes.length > 0 && (
            <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
              <p className="font-semibold text-fg">Good to know</p>
              <ul className="mt-2 space-y-2 text-sm text-body">
                {advice.notes.map((n) => (
                  <li key={n} className="flex gap-2">
                    <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-electric" />
                    {n}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <AiExplain key={advice.generatedAt} advice={advice} />

          <div className="space-y-4 rounded-2xl border border-line bg-section-tint/60 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-display text-lg font-semibold text-fg">Loading plan for each container</p>
                <p className="text-xs text-muted">{option.label} — pick a container to see its 3D plan, weight and loading guide.</p>
              </div>
              <FleetStrip option={option} selected={containerIdx} onPick={onContainer} />
            </div>
            <div role="tablist" aria-label="Containers" className="flex gap-2 overflow-x-auto pb-1">
              {option.containers.map((c, k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={k === containerIdx}
                  aria-controls="ciq-fleet-plan"
                  onClick={() => onContainer(k)}
                  className={cn("shrink-0 rounded-xl border px-3 py-2 text-left text-xs", k === containerIdx ? "border-electric bg-white shadow-sm" : "border-line bg-white/70 hover:border-line-strong")}
                >
                  <span className="block font-semibold text-fg">
                    {k + 1}. {short(c.presetId)}
                    {c.special && <span className="ml-1 rounded-full bg-[#f0a500]/20 px-1.5 py-px text-[10px] font-semibold text-[#8a5a00]">{c.plan.oog ? "Out of gauge" : "Special"}</span>}
                  </span>
                  <span className="text-muted">
                    {fmt.int(c.plan.totals.units)} {c.plan.totals.units === 1 ? "unit" : "units"} · {fmt.pct(c.plan.actualUtilization)} full
                  </span>
                </button>
              ))}
            </div>
            {container && (
              <div id="ciq-fleet-plan" role="tabpanel" className={cn(stale && "opacity-60")}>
                <ResultsPanel
                  key={`${option.id}-${containerIdx}-${advice.generatedAt}`}
                  result={container.plan}
                  stale={stale}
                  pdfBusy={pdfBusy}
                  pdfError=""
                  onDownloadPdf={onDownloadPdf}
                  onDownloadCsv={onDownloadCsv}
                  onIndicators={onIndicators}
                  onRecommendation={() => undefined}
                  onEdit={onEdit}
                  onReset={onReset}
                  embedded={{ id: "ciq-fleet-container", title: `Container ${containerIdx + 1} of ${option.containerCount} · ${getPreset(container.presetId).name.replace(/ \(.*\)$/, "")}` }}
                />
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
