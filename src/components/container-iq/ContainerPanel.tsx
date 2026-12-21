"use client";

import { Info, RotateCcw, TriangleAlert } from "lucide-react";
import { getPreset, internalCbm, kindOf, KIND_INFO, presetsOfKind, type ContainerKind, type ContainerPresetId, type ContainerSpec, type SpecIssue } from "@/lib/container-iq/containers";
import { cn } from "@/lib/utils";
import { NumberInput, Toggle } from "./inputs";
import { KindIcon } from "./KindIcon";
import { fmt } from "./viz";

type Field = { key: keyof ContainerSpec; label: string; unit: string };

const FIELDS: Record<ContainerKind, Field[]> = {
  dry: [
    { key: "length", label: "Internal length", unit: "cm" },
    { key: "width", label: "Internal width", unit: "cm" },
    { key: "height", label: "Internal height", unit: "cm" },
    { key: "doorWidth", label: "Door width", unit: "cm" },
    { key: "doorHeight", label: "Door height", unit: "cm" },
    { key: "maxPayload", label: "Maximum payload", unit: "kg" },
  ],
  open_top: [
    { key: "length", label: "Internal length", unit: "cm" },
    { key: "width", label: "Internal width", unit: "cm" },
    { key: "height", label: "Internal height (to top rails)", unit: "cm" },
    { key: "doorWidth", label: "Door width", unit: "cm" },
    { key: "doorHeight", label: "Door height (header in place)", unit: "cm" },
    { key: "roofLength", label: "Roof opening length", unit: "cm" },
    { key: "roofWidth", label: "Roof opening width", unit: "cm" },
    { key: "maxPayload", label: "Maximum payload", unit: "kg" },
  ],
  flat_rack: [
    { key: "length", label: "Length between end walls", unit: "cm" },
    { key: "width", label: "Deck width", unit: "cm" },
    { key: "height", label: "End-wall height above deck", unit: "cm" },
    { key: "maxPayload", label: "Maximum payload (spread evenly)", unit: "kg" },
  ],
};

const KINDS: ContainerKind[] = ["dry", "open_top", "flat_rack"];
const num = (v: unknown) => (typeof v === "number" ? v : NaN);

/** Section A — container type, size and editable reference values (plus out-of-gauge limits). */
export function ContainerPanel({
  presetId,
  spec,
  issues,
  onPreset,
  onSpec,
}: {
  presetId: ContainerPresetId;
  spec: ContainerSpec;
  issues: SpecIssue[];
  onPreset: (id: ContainerPresetId) => void;
  onSpec: (spec: ContainerSpec) => void;
}) {
  const kind = kindOf(spec);
  const info = KIND_INFO[kind];
  const fields = FIELDS[kind];
  const preset = getPreset(presetId);
  const edited = presetId !== "custom" && fields.some((f) => spec[f.key] !== preset.spec[f.key]);
  const dims = fields.slice(0, 3);
  const cbm = dims.every((f) => Number.isFinite(num(spec[f.key])) && num(spec[f.key]) > 0) ? internalCbm(spec) : null;
  const errorFor = (k: keyof ContainerSpec) => issues.find((i) => i.field === k)?.message;
  const set = (patch: Partial<ContainerSpec>) => onSpec({ ...spec, ...patch });
  const walls = kind === "flat_rack" ? "end walls" : "walls";

  return (
    <section aria-labelledby="ciq-container" className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">Step 1</p>
          <h2 id="ciq-container" className="mt-1 font-display text-xl font-semibold text-fg">
            Choose your container
          </h2>
        </div>
        {edited && (
          <button type="button" onClick={() => onPreset(presetId)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline">
            <RotateCcw aria-hidden className="size-3.5" /> Reset to reference values
          </button>
        )}
      </div>

      {/* Container type */}
      <div role="radiogroup" aria-label="Container type" className="mt-4 grid grid-cols-3 gap-2">
        {KINDS.map((k) => {
          const active = kind === k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => !active && onPreset(presetsOfKind(k)[0]!.id)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-colors sm:flex-row sm:gap-3 sm:px-3 sm:text-left",
                active ? "border-electric bg-electric/[0.07] text-electric ring-1 ring-electric" : "border-line-strong bg-white text-body hover:border-electric/60",
              )}
            >
              <KindIcon kind={k} className="h-7 w-12 shrink-0" />
              <span className="font-display text-sm font-semibold text-fg">{KIND_INFO[k].label}</span>
            </button>
          );
        })}
      </div>

      {/* What it is and how it's loaded */}
      <div className="mt-3 grid gap-x-6 gap-y-1.5 rounded-xl bg-section-tint px-4 py-3 text-xs text-body sm:grid-cols-3">
        <p>
          <span className="block font-semibold text-fg">What it is</span>
          {info.summary}
        </p>
        <p>
          <span className="block font-semibold text-fg">Best for</span>
          {info.bestFor}
        </p>
        <p>
          <span className="block font-semibold text-fg">How it&apos;s loaded</span>
          {info.loading}
        </p>
      </div>

      {/* Size */}
      <div role="radiogroup" aria-label="Container size" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[...presetsOfKind(kind), null].map((p) => {
          const id: ContainerPresetId = p ? p.id : "custom";
          const active = presetId === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onPreset(id)}
              className={cn("rounded-xl border px-3 py-2.5 text-left transition-colors", active ? "border-electric bg-electric/[0.07] ring-1 ring-electric" : "border-line-strong bg-white hover:border-electric/60")}
            >
              <span className="block font-display text-sm font-semibold text-fg">{p ? p.shortName : "Custom"}</span>
              <span className="block text-[11px] leading-snug text-muted">{p ? p.name.replace(" Container", "") : "Enter your own figures"}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
        {fields.map((f) => (
          <NumberInput key={f.key} id={`ciq-c-${f.key}`} label={f.label} unit={f.unit} value={num(spec[f.key])} error={errorFor(f.key)} onChange={(v) => set({ [f.key]: v })} min={1} />
        ))}
      </div>

      {kind !== "dry" && (
        <fieldset className="mt-5 rounded-xl border border-[#fab219]/60 bg-[#fab219]/[0.06] p-4">
          <legend className="px-1 text-sm font-semibold text-fg">Out-of-gauge cargo (optional)</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Toggle id="ciq-oh" label={`Allow cargo taller than the ${walls} (over-height)`} checked={Boolean(spec.allowOverHeight)} onChange={(v) => set({ allowOverHeight: v })} />
              {spec.allowOverHeight && (
                <NumberInput id="ciq-c-maxCargoHeight" label={`Tallest cargo allowed, from the ${kind === "flat_rack" ? "deck" : "floor"}`} unit="cm" value={num(spec.maxCargoHeight)} error={errorFor("maxCargoHeight")} onChange={(v) => set({ maxCargoHeight: v })} min={1} />
              )}
            </div>
            {kind === "flat_rack" && (
              <div className="space-y-2">
                <Toggle id="ciq-ow" label="Allow cargo wider than the deck (overhang)" checked={Boolean(spec.allowOverWidth)} onChange={(v) => set({ allowOverWidth: v })} />
                {spec.allowOverWidth && <NumberInput id="ciq-c-maxOverhang" label="Largest overhang on each side" unit="cm" value={num(spec.maxOverhang)} error={errorFor("maxOverhang")} onChange={(v) => set({ maxOverhang: v })} min={1} />}
              </div>
            )}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-body">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-[#a86a00]" />
            Out-of-gauge cargo needs carrier approval and special stowage, and usually costs extra. What&apos;s accepted depends on the carrier, vessel and route — these are planning limits only.
            {kind === "flat_rack" ? " Over-width cargo is centred on the deck with equal overhang on both sides." : " The tarpaulin can't be closed over over-height cargo."}
          </p>
        </fieldset>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-section-tint px-4 py-3 text-sm">
        <span className="text-body">
          {kind === "flat_rack" ? "Space within the end walls" : "Internal volume"}: <strong className="text-fg">{cbm === null ? "—" : fmt.cbm(cbm)}</strong>
          {edited && <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-[11px] text-muted">Edited</span>}
        </span>
        <span className="flex items-start gap-1.5 text-xs text-muted">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          Typical reference values. Actual figures vary by manufacturer, configuration, carrier and equipment condition — check yours.
        </span>
      </div>
    </section>
  );
}
