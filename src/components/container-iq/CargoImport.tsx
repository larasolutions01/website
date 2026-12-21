"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { AlertTriangle, CheckCircle2, Columns3, FileUp, ListChecks, Loader2, Sparkles, X } from "lucide-react";
import type { CargoItem } from "@/lib/container-iq/cargo";
import { CARGO_CATEGORIES } from "@/lib/container-iq/cargo";
import { DIM_TO_CM, DIM_UNITS, parseDims, toCargoItems, WEIGHT_UNITS, type DimUnit, type ImportDraft, type ImportSettings, type WeightUnit } from "@/lib/container-iq/import/extract";
import { AI_FILE_TYPES, AI_LIMITS } from "@/lib/container-iq/import/ai";
import { MAX_FILE_MB, type AiFile } from "@/lib/container-iq/import/read-file";
import type { Table } from "@/lib/container-iq/import/readers";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { ColumnMapper } from "./ColumnMapper";
import { fmt } from "./viz";

/** idle → reading → done (applied automatically) or review (something to fill in or confirm); failed / ai / map are the fallbacks. */
type Phase = "idle" | "reading" | "review" | "done" | "failed" | "ai" | "map";

interface Loaded {
  file: File;
  kind: string;
  text: string;
  tables: Table[];
  aiFile: AiFile | null;
  notes: string[];
}

const UNIT_LABEL: Record<DimUnit, string> = { mm: "millimetres (mm)", cm: "centimetres (cm)", m: "metres (m)", in: "inches (in)", ft: "feet (ft)" };
const WEIGHT_LABEL: Record<WeightUnit, string> = { kg: "kilograms (kg)", lb: "pounds (lb)", t: "tonnes (t)" };
const select = "rounded-lg border border-line-strong bg-white px-2 py-1.5 text-xs text-fg";

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** A photo or scan, ready for the AI reader: photos are shrunk to a 2,000 px JPEG when the browser can decode them. */
async function prepareAiFile(f: AiFile): Promise<{ mimeType: string; data: string } | null> {
  if (f.mimeType !== "application/pdf") {
    try {
      const bmp = await createImageBitmap(new Blob([f.bytes.slice()], { type: f.mimeType }));
      const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
      if (blob) return { mimeType: "image/jpeg", data: await blobToBase64(blob) };
    } catch {
      /* e.g. HEIC outside Safari: send the original if the AI accepts it */
    }
  }
  if (!AI_FILE_TYPES[f.mimeType] || f.bytes.length > AI_LIMITS.maxPdfBytes) return null;
  return { mimeType: f.mimeType, data: await blobToBase64(new Blob([f.bytes.slice()], { type: f.mimeType })) };
}

/** Every line has a size and a weight, so the cargo can be planned without asking anything. */
const complete = (items: CargoItem[]) => items.length > 0 && items.every((it) => [it.length, it.width, it.height, it.weight].every((v) => Number.isFinite(v) && v > 0));

/**
 * Step 1 — upload any packing list, invoice, spreadsheet, document, e-mail or
 * photo and fill the cargo list from it. Read in the browser first; when every
 * line has a size and a weight it's used straight away (units stay changeable on
 * the summary card). When the browser finds no package sizes, the document is
 * checked by AI by itself (the visitor can switch that off), and whichever
 * reading has more sizes is kept; anything still missing is asked for. Any
 * table layout can also be matched by hand.
 */
export function CargoImport({ hasCargo, onApply }: { hasCargo: boolean; onApply: (items: CargoItem[], mode: "replace" | "add", how: "auto" | "confirmed" | "updated") => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [settings, setSettings] = useState<ImportSettings | null>(null);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  /** The lines from this document are already in the cargo list. */
  const [applied, setApplied] = useState(false);
  /** Check with AI when the browser finds no package sizes (switchable, e.g. for confidential documents; remembered). */
  const [autoAi, setAutoAi] = useState(true);
  /** The AI reading in progress started by itself (not from the button). */
  const [aiAuto, setAiAuto] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("ciq-auto-ai") === "off") setAutoAi(false);
    } catch {
      /* storage unavailable: keep the default */
    }
  }, []);
  const toggleAutoAi = (on: boolean) => {
    setAutoAi(on);
    try {
      localStorage.setItem("ciq-auto-ai", on ? "on" : "off");
    } catch {
      /* not remembered */
    }
  };

  const preview = useMemo(() => (draft && settings ? toCargoItems(draft, settings) : null), [draft, settings]);
  const chosen = preview ? preview.items.filter((_, i) => !excluded.has(i)) : [];
  // Lines the document gives no size for (common on packing lists): one package size can fill them.
  const sizeless = draft ? draft.rows.filter((r) => r.length === null && r.width === null && r.height === null).length : 0;
  const fill = settings?.fillSize ?? { l: NaN, w: NaN, h: NaN };
  const setFill = (patch: Partial<typeof fill>) => settings && setSettings({ ...settings, fillSize: { ...fill, ...patch } });
  /** A change the visitor makes applies to every line (over units read line by line). Once the lines are in use, the cargo list follows. */
  const change = (patch: Partial<ImportSettings>, key: "dim" | "weight" | "basis") => {
    if (!settings || !draft) return;
    const next = { ...settings, ...patch, override: { ...settings.override, [key]: true } };
    setSettings(next);
    if (phase === "done") {
      const items = toCargoItems(draft, next).items.filter((_, i) => !excluded.has(i));
      if (complete(items)) onApply(items, "replace", "updated");
      else setPhase("review");
    }
  };

  const reset = () => {
    setPhase("idle");
    setLoaded(null);
    setDraft(null);
    setSettings(null);
    setExcluded(new Set());
    setError("");
    setApplied(false);
    if (input.current) input.current.value = "";
  };

  const showDraft = (d: ImportDraft) => {
    const s0: ImportSettings = { dimUnit: d.dimUnit, weightUnit: d.weightUnit, weightIsTotal: d.weightIsTotal, fillSize: null };
    setDraft(d);
    setSettings(s0);
    setExcluded(new Set());
    setError("");
    // Nothing missing → use the lines straight away (no confirmation click).
    const items = toCargoItems(d, s0).items;
    if (complete(items)) {
      onApply(items, "replace", "auto");
      track("container_iq_import_apply", { lines: items.length, mode: "auto", method: d.method });
      setApplied(true);
      setPhase("done");
    } else setPhase("review");
  };

  const settingsOf = (d: ImportDraft): ImportSettings => ({ dimUnit: d.dimUnit, weightUnit: d.weightUnit, weightIsTotal: d.weightIsTotal, fillSize: null });
  /** Lines of a reading that have a full package size. */
  const sizedLines = (d: ImportDraft) => toCargoItems(d, settingsOf(d)).items.filter((it) => [it.length, it.width, it.height].every((v) => Number.isFinite(v) && v > 0)).length;
  const aiPossible = (l: Loaded) => l.text.trim().length > 20 || Boolean(l.aiFile);

  /** Why the browser couldn't read the file, in plain words. */
  const failMessage = (out: { aiFile: AiFile | null; text: string; tables: Table[]; notes: string[] }) =>
    out.aiFile && !out.text.trim()
      ? out.aiFile.mimeType === "application/pdf"
        ? "This PDF is a scan (it has no selectable text), so it can't be read in the browser."
        : "This is a photo or image, so its text can't be read in the browser."
      : !parseDims(out.text) && !/\b(gross|net)?\s*(weight|wt)\b[^\n]{0,40}\b(per|each|\/)\s*(package|pkg|box|pallet|carton|crate|case|unit)/i.test(out.text)
        ? // Nothing to read sizes from (typically a commercial invoice): say what's missing instead of blaming the columns.
          "This document doesn't give a size or a weight for each package — invoices usually don't. Upload the packing list for this shipment, or match the columns yourself."
        : out.tables.length
          ? "We couldn't tell which columns hold the cargo details."
          : (out.notes[0] ?? "We couldn't find any cargo lines in this file (a description with a quantity and a weight, or package sizes).");

  const read = async (file: File) => {
    setError("");
    setPhase("reading");
    try {
      const { readCargoFile } = await import("@/lib/container-iq/import/read-file");
      const out = await readCargoFile(file);
      const l: Loaded = { file, kind: out.kind, text: out.text, tables: out.tables, aiFile: out.aiFile, notes: out.notes };
      setLoaded(l);
      track("container_iq_import", { format: out.kind, found: out.draft ? out.draft.rows.length : 0, method: out.draft?.method ?? "none" });
      // Package sizes missing (or no lines at all): check the document with AI straight away, unless switched off.
      const lines = out.draft ? toCargoItems(out.draft, settingsOf(out.draft)).items.length : 0;
      const missing = !out.draft || sizedLines(out.draft) < lines;
      if (missing && autoAi && aiPossible(l)) return await readWithAi(l, out.draft, true, failMessage(out));
      if (out.draft) showDraft(out.draft);
      else {
        setError(failMessage(out));
        setPhase("failed");
      }
    } catch (e) {
      setLoaded(null);
      setError((e as Error).message || "We couldn't read that file.");
      setPhase("failed");
    }
  };

  const canUseAi = Boolean(loaded && aiPossible(loaded));
  const canMap = Boolean(loaded?.tables.length);

  /**
   * Read the document with AI — by itself when the browser found no sizes, or on the button. The reading with more
   * package sizes wins; if the AI can't help (or isn't available), the browser's reading is kept.
   */
  const readWithAi = async (l: Loaded | null = loaded, fallback: ImportDraft | null = draft, auto = false, failText = "") => {
    if (!l) return;
    setError("");
    setAiAuto(auto);
    setPhase("ai");
    try {
      let payload: Record<string, unknown>;
      if (l.aiFile && l.text.trim().length <= 20) {
        const file = await prepareAiFile(l.aiFile);
        if (!file) throw new Error("This file is too large or in a format the AI can't read. Please upload a JPG, PNG or PDF of up to 4 MB.");
        payload = { file };
      } else payload = { text: l.text.slice(0, AI_LIMITS.maxTextChars) };
      const res = await fetch("/api/container-iq/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, website: "" }) });
      const json = (await res.json().catch(() => ({}))) as { items?: unknown[]; notes?: string[]; error?: string };
      if (!res.ok) throw new Error(json.error || "AI reading failed. Please try again.");
      const { fromAiItems, parseAiResponse } = await import("@/lib/container-iq/import/ai");
      const { items, notes } = parseAiResponse(json);
      track("container_iq_import_ai", { format: l.kind, found: items.length, auto });
      const aiDraft = items.length ? fromAiItems(items, notes, "file" in payload ? (l.aiFile?.mimeType === "application/pdf" ? "from the scanned PDF" : "from the photo") : "from the document's text") : null;
      if (aiDraft && (!fallback || sizedLines(aiDraft) > sizedLines(fallback))) return showDraft(aiDraft);
      if (fallback) {
        if (auto) fallback.notes = [...fallback.notes, "Checked with AI as well: no more package sizes were found in this document."];
        return showDraft(fallback);
      }
      setError(auto ? `${failText} It was checked with AI as well, and no cargo lines were found.` : "The AI couldn't find any cargo lines (packages with a quantity, weight or size) in this document.");
      setPhase("failed");
    } catch (e) {
      const msg = (e as Error).message;
      if (fallback) {
        showDraft(fallback);
        setError(auto ? `The AI check couldn't run (${msg}), so this is what was read in your browser.` : msg);
      } else {
        setError(auto ? `${failText} (The AI check couldn't run: ${msg})` : msg);
        setPhase("failed");
      }
    }
  };

  const apply = (mode: "replace" | "add") => {
    if (!draft || !settings || !chosen.length) return;
    // Fresh ids for the rows that go into the cargo list.
    const items = toCargoItems(draft, settings).items.filter((_, i) => !excluded.has(i));
    onApply(items, applied ? "replace" : mode, applied ? "updated" : "confirmed");
    track("container_iq_import_apply", { lines: items.length, mode: applied ? "update" : mode, method: draft.method });
    setApplied(true);
    setPhase("done");
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void read(f);
  };

  const aiNotice = (
    <p className="text-[11px] leading-snug text-muted">
      AI reading sends {loaded?.aiFile && (loaded.text.trim().length <= 20) ? "this file" : "this document’s text"} to Google Gemini to pick out the cargo lines. LARA Solutions doesn&apos;t store it, but on Gemini&apos;s free tier Google may use it to improve its products — don&apos;t use AI reading for confidential documents.{" "}
      <a href="/privacy#container-iq" className="underline hover:text-fg">
        Privacy
      </a>
      . A few documents per day.
    </p>
  );

  return (
    <div className="mt-4">
      {/* Any file: the real type is detected from its contents. */}
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />

      {phase === "idle" && (
        <div
          onDragOver={(e) => (e.preventDefault(), setDragging(true))}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn("flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-5 py-8 text-center transition-colors sm:py-10", dragging ? "border-electric bg-electric/[0.06]" : "border-electric/35 bg-electric/[0.03]")}
        >
          <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl bg-electric/10 text-electric">
            <FileUp className="size-6" />
          </span>
          <div>
            <p className="font-display text-lg font-semibold text-fg">Drop your packing list here</p>
            <p className="mx-auto mt-1 max-w-xl text-sm text-body">Packing list, commercial invoice, booking note, spreadsheet, e-mail or a photo. ContainerIQ reads the cargo and plans the containers for you.</p>
          </div>
          <button type="button" onClick={() => input.current?.click()} className="inline-flex items-center gap-2 rounded-full bg-electric px-6 py-3 font-display text-base font-semibold text-white shadow-lg transition-transform hover:-translate-y-0.5 hover:bg-electric-deep">
            <FileUp aria-hidden className="size-5" /> Upload a document
          </button>
          <p className="max-w-xl text-xs text-muted">
            Any format — PDF, Excel, CSV, Word, OpenDocument, RTF, web page, e-mail (.eml, .msg), ZIP or a photo — up to {MAX_FILE_MB} MB. Read in your browser first.
          </p>
          <label className="flex max-w-xl cursor-pointer items-start gap-2 text-left text-xs text-body">
            <input type="checkbox" checked={autoAi} onChange={(e) => toggleAutoAi(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-electric" />
            <span>
              <strong className="font-semibold text-fg">Check with AI when sizes can&apos;t be found</strong> — photos, scans and unusual layouts are then read by Google Gemini. LARA Solutions doesn&apos;t store
              them, but on Gemini&apos;s free tier Google may use them to improve its products, so switch this off for confidential documents.{" "}
              <a href="/privacy#container-iq" className="underline hover:text-fg">
                Privacy
              </a>
            </span>
          </label>
        </div>
      )}

      {(phase === "reading" || phase === "ai") && (
        <p role="status" className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-section-tint px-4 py-8 text-sm text-body">
          <Loader2 aria-hidden className="size-4 animate-spin text-electric" />
          {phase === "ai" ? (aiAuto ? "No package sizes found in your browser — checking the document with AI…" : "Reading your document with AI…") : `Reading ${loaded?.file.name ?? "your file"}…`}
        </p>
      )}

      {phase === "failed" && (
        <div role="alert" className="rounded-xl border border-[#fab219]/60 bg-[#fab219]/[0.08] p-4 text-sm">
          <p className="flex items-start gap-2 font-medium text-fg">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-[#a86a00]" /> {error}
          </p>
          {loaded?.notes.length ? (
            <ul className="mt-2 space-y-0.5 text-xs text-body">
              {loaded.notes.slice(0, 4).map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
          {(canMap || canUseAi) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {canMap && (
                <button type="button" onClick={() => setPhase("map")} className="inline-flex items-center gap-1.5 rounded-full bg-electric px-4 py-2 text-xs font-semibold text-white hover:bg-electric-deep">
                  <Columns3 aria-hidden className="size-4" /> Match the columns yourself
                </button>
              )}
              {canUseAi && (
                <button type="button" onClick={() => void readWithAi()} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-xs font-semibold text-white">
                  <Sparkles aria-hidden className="size-4" /> Read it with AI
                </button>
              )}
            </div>
          )}
          {canUseAi && <div className="mt-2">{aiNotice}</div>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => (reset(), setTimeout(() => input.current?.click(), 0))} className="rounded-full border border-line-strong bg-white px-3.5 py-1.5 text-xs font-semibold text-fg">
              Try another file
            </button>
            <button type="button" onClick={reset} className="rounded-full px-3.5 py-1.5 text-xs font-semibold text-muted hover:text-fg">
              Enter cargo manually
            </button>
          </div>
        </div>
      )}

      {phase === "map" && loaded && (
        <ColumnMapper tables={loaded.tables} text={loaded.text} onDraft={showDraft} onCancel={() => setPhase(draft ? "review" : "failed")} />
      )}

      {phase === "done" && draft && settings && preview && (
        <section aria-labelledby="ciq-import-done" className="rounded-2xl border border-[#0ca30c]/35 bg-[#0ca30c]/[0.04] p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-[#0ca30c]" />
              <div className="min-w-0">
                <h3 id="ciq-import-done" className="font-display text-base font-semibold text-fg">
                  Read {chosen.length} cargo line{chosen.length === 1 ? "" : "s"} from {loaded?.file.name ?? "your file"}
                </h3>
                <p className="text-xs text-muted">
                  {draft.method === "ai" ? "Read by AI" : "Read in your browser"} · {draft.source}. They&apos;re in your cargo list below and your containers are planned.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => (reset(), setTimeout(() => input.current?.click(), 0))} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-white px-3.5 py-1.5 text-xs font-semibold text-fg hover:border-electric">
              <FileUp aria-hidden className="size-3.5" /> Upload another document
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-body">
            <label className="flex items-center gap-1.5">
              Sizes in
              <select value={settings.dimUnit} onChange={(e) => change({ dimUnit: e.target.value as DimUnit }, "dim")} className={select}>
                {DIM_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABEL[u]}
                  </option>
                ))}
              </select>
              {draft.dimUnitAssumed && !settings.override?.dim && <span className="font-semibold text-[#8a5a00]">assumed — please check</span>}
            </label>
            <label className="flex items-center gap-1.5">
              Weight in
              <select value={settings.weightUnit} onChange={(e) => change({ weightUnit: e.target.value as WeightUnit }, "weight")} className={select}>
                {WEIGHT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {WEIGHT_LABEL[u]}
                  </option>
                ))}
              </select>
              {draft.weightUnitAssumed && !settings.override?.weight && <span className="font-semibold text-[#8a5a00]">assumed</span>}
            </label>
            <label className="flex items-center gap-1.5">
              Weight is
              <select value={settings.weightIsTotal ? "total" : "unit"} onChange={(e) => change({ weightIsTotal: e.target.value === "total" }, "basis")} className={select}>
                <option value="unit">per unit</option>
                <option value="total">total for the line</option>
              </select>
              {draft.weightBasisAssumed && !settings.override?.basis && <span className="font-semibold text-[#8a5a00]">assumed — please check</span>}
            </label>
          </div>
          {[...draft.notes, ...preview.warnings].length > 0 && (
            <ul className="mt-2 space-y-1">
              {[...draft.notes, ...preview.warnings].slice(0, 4).map((n) => (
                <li key={n} className="flex items-start gap-1.5 text-xs text-body">
                  <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-[#a86a00]" /> {n}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={() => setPhase("review")} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
              <ListChecks aria-hidden className="size-3.5" /> See what was read
            </button>
            {canMap && (
              <button type="button" onClick={() => setPhase("map")} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
                <Columns3 aria-hidden className="size-3.5" /> Not right? Match the columns
              </button>
            )}
            {draft.method !== "ai" && canUseAi && (
              <button type="button" onClick={() => void readWithAi()} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
                <Sparkles aria-hidden className="size-3.5" /> Read it with AI instead
              </button>
            )}
          </div>
          {draft.method !== "ai" && canUseAi && <div className="mt-1">{aiNotice}</div>}
        </section>
      )}

      {phase === "review" && draft && settings && preview && (
        <section aria-labelledby="ciq-import-title" className="rounded-xl border border-electric/40 bg-electric/[0.03] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 id="ciq-import-title" className="font-display text-base font-semibold text-fg">
                Found {preview.items.length} cargo line{preview.items.length === 1 ? "" : "s"} in {loaded?.file.name ?? "your file"}
              </h3>
              <p className="text-xs text-muted">
                {draft.method === "ai" ? "Read by AI" : "Read in your browser"} · {draft.source}. {complete(chosen) ? "Check the values, then use them." : "Fill in what's missing (marked ?), then use them — or fix it in the cargo list afterwards."}
              </p>
            </div>
            <button type="button" onClick={() => (applied ? setPhase("done") : reset())} className="rounded-full p-1.5 text-muted hover:bg-white hover:text-fg" aria-label={applied ? "Close" : "Cancel import"}>
              <X aria-hidden className="size-4" />
            </button>
          </div>

          {/* Units (detected, or assumed and flagged) */}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-body">
            <label className="flex items-center gap-1.5">
              Dimensions in
              <select value={settings.dimUnit} onChange={(e) => change({ dimUnit: e.target.value as DimUnit }, "dim")} className={select}>
                {DIM_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABEL[u]}
                  </option>
                ))}
              </select>
              {draft.dimUnitAssumed && <span className="font-semibold text-[#8a5a00]">assumed — please check</span>}
            </label>
            <label className="flex items-center gap-1.5">
              Weight in
              <select value={settings.weightUnit} onChange={(e) => change({ weightUnit: e.target.value as WeightUnit }, "weight")} className={select}>
                {WEIGHT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {WEIGHT_LABEL[u]}
                  </option>
                ))}
              </select>
              {draft.weightUnitAssumed && <span className="font-semibold text-[#8a5a00]">assumed</span>}
            </label>
            <label className="flex items-center gap-1.5">
              Weight column is
              <select value={settings.weightIsTotal ? "total" : "unit"} onChange={(e) => change({ weightIsTotal: e.target.value === "total" }, "basis")} className={select}>
                <option value="unit">per unit</option>
                <option value="total">total for the line</option>
              </select>
              {draft.weightBasisAssumed && <span className="font-semibold text-[#8a5a00]">assumed — please check</span>}
            </label>
          </div>
          {draft.method === "ai" && <p className="mt-1 text-[11px] text-muted">The AI reported each line&apos;s own units; they were converted to cm and kg.</p>}

          {sizeless > 0 && (
            <div className="mt-3 rounded-lg border border-[#fab219]/60 bg-[#fab219]/[0.08] p-3">
              <p className="text-xs font-semibold text-fg">
                Size of one package{sizeless < draft.rows.length ? ` (for the ${sizeless} line${sizeless === 1 ? "" : "s"} without a size)` : ""}
              </p>
              <p className="text-[11px] text-muted">The document doesn&apos;t give package sizes. Enter one package — for example one loaded pallet — in {UNIT_LABEL[settings.dimUnit]}.</p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                {(
                  [
                    ["l", "Length"],
                    ["w", "Width"],
                    ["h", "Height"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="text-[11px] text-body">
                    {label}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={Number.isFinite(fill[k]) ? fill[k] : ""}
                      onChange={(e) => setFill({ [k]: e.target.value === "" ? NaN : Number(e.target.value) })}
                      className="mt-0.5 block w-20 rounded-lg border border-line-strong bg-white px-2 py-1.5 text-xs tabular-nums text-fg"
                    />
                  </label>
                ))}
                <span className="pb-2 text-[11px] text-muted">{settings.dimUnit}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted">Common pallet footprints:</span>
                {(
                  [
                    [120, 80, "Euro"],
                    [120, 100, ""],
                    [110, 110, ""],
                  ] as const
                ).map(([l, w, tag]) => (
                  <button
                    key={`${l}x${w}`}
                    type="button"
                    onClick={() => setFill({ l: +(l / DIM_TO_CM[settings.dimUnit]).toFixed(2), w: +(w / DIM_TO_CM[settings.dimUnit]).toFixed(2) })}
                    className="rounded-full border border-line-strong bg-white px-2.5 py-1 text-[11px] font-medium text-fg hover:border-electric"
                  >
                    {l} × {w} cm{tag ? ` (${tag})` : ""}
                  </button>
                ))}
                <span className="text-[11px] text-muted">— then add the loaded height.</span>
              </div>
            </div>
          )}

          <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[28rem] text-left text-xs">
              <thead className="sticky top-0 bg-section-tint text-muted">
                <tr>
                  <th className="w-8 px-2 py-1.5">
                    <span className="sr-only">Include</span>
                  </th>
                  <th className="px-2 py-1.5">Cargo</th>
                  <th className="whitespace-nowrap px-2 py-1.5">L × W × H (cm)</th>
                  <th className="px-2 py-1.5 text-right">kg / unit</th>
                  <th className="px-2 py-1.5 text-right">Qty</th>
                  <th className="px-2 py-1.5">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {preview.items.map((it, i) => {
                  const off = excluded.has(i);
                  const bad = (v: number) => !Number.isFinite(v);
                  const cell = (v: number) => (bad(v) ? <span className="font-semibold text-danger">?</span> : v.toLocaleString("en-IN", { maximumFractionDigits: 1 }));
                  return (
                    <tr key={i} className={cn(off && "opacity-45")}>
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          checked={!off}
                          aria-label={`Include ${it.name}`}
                          onChange={() =>
                            setExcluded((s) => {
                              const n = new Set(s);
                              if (n.has(i)) n.delete(i);
                              else n.add(i);
                              return n;
                            })
                          }
                          className="size-4 accent-electric"
                        />
                      </td>
                      <td className="max-w-[12rem] truncate px-2 py-1.5 text-fg" title={it.name}>
                        {it.name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                        {cell(it.length)} × {cell(it.width)} × {cell(it.height)}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{bad(it.weight) ? <span className="font-semibold text-danger">?</span> : it.weight.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{fmt.int(it.quantity)}</td>
                      <td className="px-2 py-1.5 text-muted">{CARGO_CATEGORIES.find((c) => c.id === it.category)?.label ?? it.category}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {[...draft.notes, ...preview.warnings].length > 0 && (
            <ul className="mt-3 space-y-1">
              {[...draft.notes, ...preview.warnings].map((n) => (
                <li key={n} className="flex items-start gap-1.5 text-xs text-body">
                  <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-[#a86a00]" /> {n}
                </li>
              ))}
            </ul>
          )}
          {error && <p className="mt-2 text-xs text-danger">{error}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {applied ? (
              <button type="button" disabled={!chosen.length} onClick={() => apply("replace")} className="rounded-full bg-electric px-4 py-2 text-xs font-semibold text-white hover:bg-electric-deep disabled:opacity-50">
                Update my cargo list
              </button>
            ) : hasCargo ? (
              <>
                <button type="button" disabled={!chosen.length} onClick={() => apply("add")} className="rounded-full bg-electric px-4 py-2 text-xs font-semibold text-white hover:bg-electric-deep disabled:opacity-50">
                  Add {chosen.length} to my cargo list
                </button>
                <button type="button" disabled={!chosen.length} onClick={() => apply("replace")} className="rounded-full border border-line-strong bg-white px-4 py-2 text-xs font-semibold text-fg disabled:opacity-50">
                  Replace my cargo list
                </button>
              </>
            ) : (
              <button type="button" disabled={!chosen.length} onClick={() => apply("replace")} className="rounded-full bg-electric px-4 py-2 text-xs font-semibold text-white hover:bg-electric-deep disabled:opacity-50">
                Use these {chosen.length} line{chosen.length === 1 ? "" : "s"} and plan my containers
              </button>
            )}
            <button type="button" onClick={() => (applied ? setPhase("done") : reset())} className="rounded-full px-3 py-2 text-xs font-semibold text-muted hover:text-fg">
              {applied ? "Close" : "Cancel"}
            </button>
            <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
              {canMap && (
                <button type="button" onClick={() => setPhase("map")} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
                  <Columns3 aria-hidden className="size-3.5" /> Not right? Match the columns
                </button>
              )}
              {draft.method !== "ai" && canUseAi && (
                <button type="button" onClick={() => void readWithAi()} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
                  <Sparkles aria-hidden className="size-3.5" /> Read it with AI
                </button>
              )}
            </div>
          </div>
          {draft.method !== "ai" && canUseAi && <div className="mt-1 sm:text-right">{aiNotice}</div>}
        </section>
      )}
    </div>
  );
}
