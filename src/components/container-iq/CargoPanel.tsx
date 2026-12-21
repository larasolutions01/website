"use client";

import { Eraser, PackagePlus, Plus, Trash2 } from "lucide-react";
import { blankCargo, CARGO_CATEGORIES, LIMITS, type CargoCategory, type CargoErrors, type CargoItem } from "@/lib/container-iq/cargo";
import { cbmPerItem } from "@/lib/container-iq/cbm";
import { HoldToConfirm } from "@/components/ui/HoldToConfirm";
import { cn } from "@/lib/utils";
import { FieldError, inputClass, NumberInput, Toggle } from "./inputs";
import { cargoStyle, fmt } from "./viz";

/** Step 2 — the cargo list: filled from the uploaded document, editable, or typed in by hand. */
export function CargoPanel({
  items,
  errors,
  problems,
  onChange,
  onExample,
}: {
  items: CargoItem[];
  errors: Record<string, CargoErrors>;
  problems: string[];
  onChange: (items: CargoItem[]) => void;
  onExample: () => void;
}) {
  const update = (id: string, patch: Partial<CargoItem>) => onChange(items.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const remove = (id: string) => onChange(items.filter((c) => c.id !== id));

  return (
    <section aria-labelledby="ciq-cargo" className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">Step 2</p>
          <h2 id="ciq-cargo" className="mt-1 font-display text-xl font-semibold text-fg">
            Check your cargo
          </h2>
          <p className="mt-1 text-sm text-muted">Filled in from your document — change anything that&apos;s wrong and the plan updates. Sizes in centimetres, weight per unit in kilograms; stacking stays off unless you allow it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onExample} className="inline-flex items-center gap-1.5 rounded-full border border-electric/40 bg-electric/[0.06] px-3.5 py-2 text-xs font-semibold text-electric hover:bg-electric/10">
            <PackagePlus aria-hidden className="size-4" /> Load example shipment
          </button>
          {items.length > 0 && (
            <HoldToConfirm
              onConfirm={() => onChange([])}
              confirmMessage="Remove every cargo line?"
              doneLabel="Cleared"
              className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-2 text-xs font-semibold text-body hover:border-danger hover:text-danger"
            >
              <Eraser aria-hidden className="size-4" /> Hold to clear all
            </HoldToConfirm>
          )}
        </div>
      </div>

      {problems.length > 0 && (
        <ul className="mt-4 space-y-1">
          {problems.map((p) => (
            <li key={p}>
              <FieldError id={`ciq-problem-${p.length}`}>{p}</FieldError>
            </li>
          ))}
        </ul>
      )}

      {items.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-line-strong p-8 text-center">
          <p className="text-sm text-body">No cargo yet. Upload a document in step 1 and it appears here — or add your cargo by hand, or load the example shipment to see how ContainerIQ works.</p>
        </div>
      ) : (
        <ol className="mt-5 space-y-3">
          {items.map((c, i) => {
            const e = errors[c.id] ?? {};
            const style = cargoStyle(i);
            const valid = [c.length, c.width, c.height].every((v) => Number.isFinite(v) && v > 0);
            const per = valid ? cbmPerItem(c) : null;
            const id = (f: string) => `ciq-${c.id}-${f}`;
            return (
              <li key={c.id} className="rounded-xl border border-line p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm font-semibold text-fg">
                    <span aria-hidden className="flex size-6 items-center justify-center rounded-md text-xs font-bold" style={{ background: style.fill, color: style.ink }}>
                      {style.number}
                    </span>
                    Cargo {style.number}
                  </span>
                  <button type="button" onClick={() => remove(c.id)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-muted hover:bg-danger/10 hover:text-danger" aria-label={`Remove cargo ${style.number}${c.name ? ` (${c.name})` : ""}`}>
                    <Trash2 aria-hidden className="size-3.5" /> Remove
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1.3fr)_repeat(5,minmax(0,0.85fr))]">
                  <div className="col-span-2 sm:col-span-2 lg:col-span-1">
                    <label htmlFor={id("name")} className="mb-1 block text-xs font-medium text-body">
                      Cargo name or SKU
                    </label>
                    <input
                      id={id("name")}
                      value={c.name}
                      maxLength={40}
                      placeholder="e.g. CTN-A cartons"
                      onChange={(ev) => update(c.id, { name: ev.target.value })}
                      aria-invalid={Boolean(e.name) || undefined}
                      aria-describedby={e.name ? `${id("name")}-err` : undefined}
                      className={cn(inputClass, e.name ? "border-danger/70" : "border-line-strong")}
                    />
                    {e.name && <FieldError id={`${id("name")}-err`}>{e.name}</FieldError>}
                  </div>
                  <div className="col-span-2 sm:col-span-2 lg:col-span-1">
                    <label htmlFor={id("cat")} className="mb-1 block text-xs font-medium text-body">
                      Category
                    </label>
                    <select
                      id={id("cat")}
                      value={c.category}
                      onChange={(ev) => {
                        const category = ev.target.value as CargoCategory;
                        update(c.id, { category, ...(category === "pallet" ? { stackable: false } : {}) });
                      }}
                      className={cn(inputClass, "border-line-strong")}
                    >
                      {CARGO_CATEGORIES.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <NumberInput id={id("l")} label="Length" unit="cm" value={c.length} error={e.length} onChange={(v) => update(c.id, { length: v })} />
                  <NumberInput id={id("w")} label="Width" unit="cm" value={c.width} error={e.width} onChange={(v) => update(c.id, { width: v })} />
                  <NumberInput id={id("h")} label="Height" unit="cm" value={c.height} error={e.height} onChange={(v) => update(c.id, { height: v })} />
                  <NumberInput id={id("kg")} label="Weight / unit" unit="kg" value={c.weight} error={e.weight} onChange={(v) => update(c.id, { weight: v })} />
                  <NumberInput id={id("qty")} label="Quantity" value={c.quantity} error={e.quantity} step={1} min={1} onChange={(v) => update(c.id, { quantity: v })} />
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-x-5 gap-y-3">
                  <Toggle id={id("rot")} label="Allow horizontal rotation" checked={c.rotate} onChange={(v) => update(c.id, { rotate: v })} />
                  <Toggle id={id("stack")} label={c.category === "pallet" ? "Stackable (pallets: only if you're sure)" : "Stackable"} checked={c.stackable} onChange={(v) => update(c.id, { stackable: v, maxLayers: v && c.maxLayers < 2 ? 2 : c.maxLayers })} />
                  {c.stackable && (
                    <>
                      <NumberInput id={id("layers")} label="Max layers" value={c.maxLayers} error={e.maxLayers} step={1} min={1} onChange={(v) => update(c.id, { maxLayers: v })} className="w-28" />
                      <NumberInput id={id("top")} label="Max top load" unit="kg, optional" value={c.maxTopLoad || NaN} error={e.maxTopLoad} onChange={(v) => update(c.id, { maxTopLoad: Number.isFinite(v) ? v : 0 })} className="w-40" />
                    </>
                  )}
                  <p className="ml-auto text-xs text-muted">
                    {per === null ? (
                      "Enter dimensions to see the volume"
                    ) : (
                      <>
                        {fmt.cbm(per)} per unit
                        {Number.isInteger(c.quantity) && c.quantity > 0 && (
                          <>
                            {" "}
                            · <strong className="text-fg">{fmt.cbm(per * c.quantity)}</strong>
                            {Number.isFinite(c.weight) && c.weight > 0 && <> · {fmt.kg(c.weight * c.quantity)}</>}
                          </>
                        )}
                      </>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <button
        type="button"
        onClick={() => onChange([...items, blankCargo()])}
        disabled={items.length >= LIMITS.maxCargoTypes}
        className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-line-strong px-4 py-2 text-sm font-semibold text-fg hover:border-electric hover:text-electric disabled:opacity-50"
      >
        <Plus aria-hidden className="size-4" /> {items.length ? "Add another cargo" : "Add cargo by hand"}
      </button>
    </section>
  );
}
