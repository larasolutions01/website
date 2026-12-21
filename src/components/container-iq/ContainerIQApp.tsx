"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Sparkles } from "lucide-react";
import { blankCargo, exampleShipment, isBlankCargo, validateShipment, type CargoErrors, type CargoItem } from "@/lib/container-iq/cargo";
import type { PlanResult } from "@/lib/container-iq/plan";
import { DEFAULT_INDICATORS, type Indicators } from "@/lib/container-iq/weight";
import { adviseFleet, withIndicators, type AdviceResult, type AdviceSettings } from "@/lib/container-iq/advisor";
import { track } from "@/lib/analytics";
import { CargoImport } from "./CargoImport";
import { CargoPanel } from "./CargoPanel";
import { FleetAdvisor } from "./FleetAdvisor";

/** Smooth-scroll that cooperates with the site's Lenis scroller. */
function scrollToEl(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const lenis = (window as Window & { __lenis?: { scrollTo: (t: HTMLElement, o?: object) => void } }).__lenis;
  if (lenis) lenis.scrollTo(el, { offset: -96 });
  else el.scrollIntoView({ behavior: "smooth", block: "start" });
}

let logoCache: string | undefined;
/** The official logo, scaled down (unmodified artwork) so the PDF stays small. */
async function loadLogo() {
  if (logoCache) return logoCache;
  try {
    const img = new Image();
    img.src = "/brand/lara-logo-color.png";
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = Math.round((240 * img.naturalHeight) / img.naturalWidth);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    logoCache = canvas.toDataURL("image/png");
    return logoCache;
  } catch {
    return undefined;
  }
}

/** A still 3D image of the plan for the PDF; skipped quietly if WebGL isn't available. */
async function snapshot3d(result: PlanResult) {
  if (!result.placedUnits) return undefined;
  try {
    const { renderSnapshot } = await import("@/lib/container-iq/scene3d");
    const dataUrl = renderSnapshot(result);
    return dataUrl ? { dataUrl, format: "JPEG" as const } : undefined;
  } catch {
    return undefined;
  }
}

function download(content: Blob, name: string) {
  const url = URL.createObjectURL(content);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Trigger = "import" | "import_update" | "example" | "manual" | "auto";

/**
 * LARA ContainerIQ — everything runs in the visitor's browser. Cargo details
 * stay in memory on this page; nothing is uploaded or stored.
 *
 * Step 1: upload a packing list (or any document) → Step 2: the cargo it found,
 * editable → Step 3: the most cost-effective containers and a loading plan for
 * each, worked out automatically. Edits and setting changes re-plan by themselves.
 */
export function ContainerIQApp() {
  const [items, setItems] = useState<CargoItem[]>([]);
  const [rowErrors, setRowErrors] = useState<Record<string, CargoErrors>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [calcError, setCalcError] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const indicators = useRef<Indicators>(DEFAULT_INDICATORS);
  const validationRef = useRef<HTMLDivElement>(null);
  const [advice, setAdvice] = useState<AdviceResult | null>(null);
  const [adviceSettings, setAdviceSettings] = useState<AdviceSettings>({ types: ["40hc", "40dv", "20dv"], currency: "USD" });
  /** The cargo list and settings the plan on screen was made from. */
  const [plannedFor, setPlannedFor] = useState<{ items: CargoItem[] | null; settings: string }>({ items: null, settings: "" });
  const [busy, setBusy] = useState(false);
  const [optionIdx, setOptionIdx] = useState(0);
  const [containerIdx, setContainerIdx] = useState(0);
  const [importKey, setImportKey] = useState(0);

  const hasCargo = items.some((c) => !isBlankCargo(c));
  const settingsKey = JSON.stringify(adviceSettings);
  const stale = advice !== null && (items !== plannedFor.items || settingsKey !== plannedFor.settings);

  // Clear field errors as they're fixed.
  useEffect(() => {
    if (!Object.keys(rowErrors).length && !problems.length) return;
    const v = validateShipment(items);
    setRowErrors((prev) => Object.fromEntries(Object.entries(v.rows).filter(([id]) => prev[id])));
    setProblems((p) => (p.length ? v.problems : p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const focusFirstError = () => {
    setCalcError("");
    window.setTimeout(() => {
      const first = document.querySelector<HTMLElement>('#ciq-tool [aria-invalid="true"]');
      if (first) first.focus();
      else validationRef.current?.focus();
    }, 30);
  };

  /** Pick the containers and plan each one. "auto" (after an edit) stays quiet: no errors shown, no scrolling. */
  const plan = (cargo: CargoItem[], s: AdviceSettings, trigger: Trigger) => {
    const ship = validateShipment(cargo);
    const quiet = trigger === "auto";
    const jump = trigger === "import" || trigger === "example" || trigger === "manual";
    if (!quiet) {
      setRowErrors(ship.rows);
      setProblems(ship.problems);
    }
    if (!ship.ok) {
      if (jump) focusFirstError();
      return;
    }
    setBusy(true);
    setCalcError("");
    // Let the "Planning…" state paint before the (synchronous) search runs.
    window.setTimeout(() => {
      try {
        const a = adviseFleet(cargo, s, { indicators: indicators.current });
        setAdvice(a);
        setPlannedFor({ items: cargo, settings: JSON.stringify(s) });
        setOptionIdx(0);
        setContainerIdx((k) => (!jump && k < (a.options[0]?.containerCount ?? 0) ? k : 0));
        track("container_iq_advise", {
          trigger,
          cargo_types: cargo.length,
          units: cargo.reduce((n, c) => n + c.quantity, 0),
          options: a.options.length,
          containers: a.options[0]?.containerCount ?? 0,
          ranked_by: a.costBasis,
          special: a.special.length,
        });
        if (jump) window.setTimeout(() => scrollToEl("ciq-advice"), 60);
      } catch (e) {
        console.error("[container-iq] planning failed", e);
        setAdvice(null);
        setCalcError("Something went wrong while planning the containers. Please check the cargo and try again.");
      } finally {
        setBusy(false);
      }
    }, 40);
  };

  // Edits to the cargo or the container settings re-plan by themselves once the inputs settle.
  useEffect(() => {
    if (!advice || (items === plannedFor.items && settingsKey === plannedFor.settings)) return;
    const t = window.setTimeout(() => plan(items, adviceSettings, "auto"), 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, settingsKey, plannedFor]);

  /** Lines read from a document go straight into the cargo list and the containers are planned. */
  const applyImport = (imported: CargoItem[], mode: "replace" | "add", how: "auto" | "confirmed" | "updated") => {
    const next = mode === "replace" ? imported : [...items.filter((c) => !isBlankCargo(c)), ...imported];
    setItems(next);
    setRowErrors({});
    setProblems([]);
    plan(next, adviceSettings, how === "updated" ? "import_update" : "import");
  };

  const loadExample = () => {
    const ex = exampleShipment();
    setItems(ex);
    setRowErrors({});
    setProblems([]);
    track("container_iq_example");
    plan(ex, adviceSettings, "example");
  };

  const addByHand = () => {
    const row = blankCargo();
    setItems((list) => [...list, row]);
    window.setTimeout(() => {
      scrollToEl("ciq-cargo");
      document.getElementById(`ciq-${row.id}-name`)?.focus({ preventScroll: true });
    }, 60);
  };

  const onIndicators = (i: Indicators) => {
    indicators.current = i;
    if (advice) setAdvice(withIndicators(advice, i));
  };

  const reset = () => {
    setItems([]);
    setAdvice(null);
    setPlannedFor({ items: null, settings: "" });
    setRowErrors({});
    setProblems([]);
    setCalcError("");
    setImportKey((k) => k + 1);
    indicators.current = DEFAULT_INDICATORS;
    scrollToEl("ciq-tool");
  };

  const downloadPdf = async () => {
    const option = advice?.options[optionIdx];
    if (!advice || !option) return;
    setPdfBusy(true);
    setPdfError("");
    try {
      const [{ jsPDF }, { renderFleetReport, fleetReportFileName }, logo] = await Promise.all([import("jspdf"), import("@/lib/container-iq/report-pdf"), loadLogo()]);
      // 3D images for the first containers (very large fleets would make the PDF heavy).
      const snapshots: Awaited<ReturnType<typeof snapshot3d>>[] = [];
      for (const c of option.containers.slice(0, 12)) snapshots.push(await snapshot3d(c.plan));
      const label = `${new Date(advice.generatedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })} IST`;
      const doc = renderFleetReport(jsPDF, advice, optionIdx, { logoDataUrl: logo, generatedLabel: label, snapshots });
      download(doc.output("blob"), fleetReportFileName(advice));
      track("container_iq_report", { containers: option.containerCount });
    } catch (e) {
      console.error("[container-iq] PDF failed", e);
      setPdfError("We couldn't create the PDF. Please try again, or use the CSV download.");
    } finally {
      setPdfBusy(false);
    }
  };

  const downloadCsv = async () => {
    const option = advice?.options[optionIdx];
    if (!advice || !option) return;
    const { fleetCsv, fleetCsvFileName } = await import("@/lib/container-iq/report-csv");
    download(new Blob([fleetCsv(option)], { type: "text/csv;charset=utf-8" }), fleetCsvFileName(advice));
    track("container_iq_csv");
  };

  const hasErrors = Object.keys(rowErrors).length > 0 || problems.length > 0;

  return (
    <div id="ciq-tool" className="scroll-mt-28 space-y-6">
      <section aria-labelledby="ciq-upload-title" className="rounded-2xl border border-line bg-white p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent">Step 1</p>
        <h2 id="ciq-upload-title" className="mt-1 font-display text-xl font-semibold text-fg">
          Upload your packing list
        </h2>
        <p className="mt-1 text-sm text-muted">ContainerIQ reads the cargo, picks the most cost-effective containers and plans how to load each one — no forms to fill in.</p>
        <CargoImport key={importKey} hasCargo={hasCargo} onApply={applyImport} />
        <p className="mt-3 text-center text-xs text-muted">
          No document?{" "}
          <button type="button" onClick={addByHand} className="font-semibold text-accent hover:underline">
            Enter the cargo by hand
          </button>{" "}
          or{" "}
          <button type="button" onClick={loadExample} className="font-semibold text-accent hover:underline">
            try an example shipment
          </button>
          .
        </p>
      </section>

      <CargoPanel items={items} errors={rowErrors} problems={problems} onChange={setItems} onExample={loadExample} />

      {hasCargo && !advice && (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-gradient-to-r from-[#0b1f45] to-[#123a8f] p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <p className="font-display text-lg font-semibold">Ready when you are</p>
            <p className="text-sm text-white/75">ContainerIQ picks the most cost-effective containers for all of your cargo and plans how to load each one.</p>
          </div>
          <button
            type="button"
            onClick={() => plan(items, adviceSettings, "manual")}
            disabled={busy}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-white px-6 py-3 font-display text-base font-semibold text-ink shadow-lg transition-transform hover:-translate-y-0.5 disabled:opacity-70"
          >
            {busy ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <Sparkles aria-hidden className="size-5 text-electric" />}
            {busy ? "Planning your containers…" : "Plan my containers"}
          </button>
        </div>
      )}

      <div ref={validationRef} tabIndex={-1} aria-live="polite" className="outline-none">
        {hasErrors && (
          <p className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/[0.06] px-4 py-3 text-sm text-fg" role="alert">
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" /> Please fix the highlighted cargo fields — the containers are planned once every line is complete.
          </p>
        )}
        {calcError && (
          <p className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/[0.06] px-4 py-3 text-sm text-fg" role="alert">
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" /> {calcError}
          </p>
        )}
        {busy && !advice && (
          <p role="status" className="flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-6 text-sm text-body">
            <Loader2 aria-hidden className="size-4 animate-spin text-electric" /> Picking the best containers and planning each one…
          </p>
        )}
      </div>

      {advice && (
        <FleetAdvisor
          advice={advice}
          optionIdx={optionIdx}
          containerIdx={containerIdx}
          settings={adviceSettings}
          busy={busy}
          stale={stale}
          pdfBusy={pdfBusy}
          pdfError={pdfError}
          onOption={(i) => {
            setOptionIdx(i);
            setContainerIdx(0);
          }}
          onContainer={setContainerIdx}
          onSettings={setAdviceSettings}
          onUpdate={() => plan(items, adviceSettings, "manual")}
          onDownloadPdf={downloadPdf}
          onDownloadCsv={downloadCsv}
          onIndicators={onIndicators}
          onEdit={() => scrollToEl("ciq-cargo")}
          onReset={reset}
        />
      )}
    </div>
  );
}
