"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Check, ChevronLeft, ChevronRight, ClipboardCheck, Download, FileJson, FlaskConical, Loader2, MapPinned, RotateCcw, Sparkles, Store, Upload, LayoutGrid, ShieldAlert } from "lucide-react";
import { buildReport } from "@/lib/qsr-compass/report";
import { emptyAnalysis } from "@/lib/qsr-compass/defaults";
import { sampleAnalysis } from "@/lib/qsr-compass/sample";
import { clearSaved, loadSaved, parseAnalysisJson, save, serialize } from "@/lib/qsr-compass/storage";
import type { Analysis } from "@/lib/qsr-compass/types";
import { track } from "@/lib/analytics";
import { HoldToConfirm } from "@/components/ui/HoldToConfirm";
import { cn } from "@/lib/utils";
import { ProfileStep } from "./steps/ProfileStep";
import { FormatStep } from "./steps/FormatStep";
import { SitesStep } from "./steps/SitesStep";
import { FinanceStep } from "./steps/FinanceStep";
import { RiskStep, download } from "./steps/RiskStep";
import { DemandStep } from "./steps/DemandStep";
import { ReportStep } from "./steps/ReportStep";
import { Callout } from "./ui";

const STEPS = [
  { title: "Define your QSR", icon: Store },
  { title: "Compare outlet formats", icon: LayoutGrid },
  { title: "Add potential locations", icon: MapPinned },
  { title: "Financial feasibility", icon: BarChart3 },
  { title: "Risks & evidence", icon: ShieldAlert },
  { title: "Demand validation plan", icon: FlaskConical },
  { title: "Decision report", icon: ClipboardCheck },
];

const STEP_KEY = "lara-qsr-compass:step";

let logoCache: string | undefined;
async function loadLogo(): Promise<string | undefined> {
  if (logoCache) return logoCache;
  try {
    const img = new Image();
    img.src = "/brand/lara-logo-white.png";
    await img.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 360 / img.naturalWidth);
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    logoCache = canvas.toDataURL("image/png");
    return logoCache;
  } catch {
    return undefined;
  }
}

export function QsrCompassApp() {
  const [a, setA] = useState<Analysis>(() => emptyAnalysis());
  const [step, setStep] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "good" | "warn" | "bad"; text: string } | null>(null);
  const [saved, setSaved] = useState<"idle" | "saved" | "unavailable">("idle");
  const [pdfBusy, setPdfBusy] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLOListElement>(null);

  // Phones: keep the current step visible in the sideways-scrolling step strip.
  useEffect(() => {
    const ol = stripRef.current;
    const li = ol?.children[step] as HTMLElement | undefined;
    if (!ol || !li || ol.scrollWidth <= ol.clientWidth) return;
    const lr = li.getBoundingClientRect();
    const or = ol.getBoundingClientRect();
    ol.scrollTo({ left: ol.scrollLeft + lr.left - or.left - ol.clientWidth / 2 + lr.width / 2 });
  }, [step]);

  const report = useMemo(() => buildReport(a), [a]);

  const go = useCallback((n: number) => {
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
  }, []);

  const loadSample = useCallback(() => {
    setA(sampleAnalysis());
    setNotice({ tone: "warn", text: "Loaded the fictional UrbanBite Burgers sample. Every figure is a made-up example — change anything to see the results update." });
    track("qsr_compass_sample", {});
    go(0);
  }, [go]);

  const startFresh = useCallback(() => {
    go(0);
  }, [go]);

  // Restore a saved analysis, and listen to the page's hero buttons.
  useEffect(() => {
    const restored = loadSaved();
    if (restored) {
      setA(restored);
      try {
        const s = Number(window.localStorage.getItem(STEP_KEY));
        if (Number.isInteger(s) && s >= 0 && s < STEPS.length) setStep(s);
      } catch {
        /* storage unavailable */
      }
      setNotice({ tone: "info", text: "Restored your saved analysis from this device." });
    }
    setHydrated(true);
    const onSample = () => loadSample();
    const onStart = () => startFresh();
    const onConsult = () => {
      setStep(STEPS.length - 1);
      setTimeout(() => document.getElementById("qsr-consult")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    };
    window.addEventListener("qsr:sample", onSample);
    window.addEventListener("qsr:start", onStart);
    window.addEventListener("qsr:consult", onConsult);
    if (window.location.hash === "#sample") loadSample();
    return () => {
      window.removeEventListener("qsr:sample", onSample);
      window.removeEventListener("qsr:start", onStart);
      window.removeEventListener("qsr:consult", onConsult);
    };
  }, [loadSample, startFresh]);

  // Autosave on this device.
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      const ok = save(a);
      try {
        window.localStorage.setItem(STEP_KEY, String(step));
      } catch {
        /* ignore */
      }
      setSaved(ok ? "saved" : "unavailable");
    }, 400);
    return () => clearTimeout(t);
  }, [a, step, hydrated]);

  const update = useCallback((fn: (d: Analysis) => void) => {
    setA((prev) => {
      const d = structuredClone(prev);
      fn(d);
      d.updatedAt = new Date().toISOString();
      return d;
    });
  }, []);

  const reset = () => {
    clearSaved();
    setA(emptyAnalysis());
    setNotice({ tone: "info", text: "Started a new, empty analysis." });
    go(0);
  };

  const exportJson = () => {
    const slug = (a.profile.businessName || "qsr").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "qsr";
    download(`${slug}-qsr-compass.json`, serialize(a), "application/json");
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) return setNotice({ tone: "bad", text: "That file is too large to be a QSR Compass analysis." });
    const r = parseAnalysisJson(await file.text());
    if (!r.ok) return setNotice({ tone: "bad", text: r.error });
    setA(r.analysis);
    setNotice({ tone: "good", text: `Imported “${file.name}”.` });
    go(0);
  };

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const [{ jsPDF }, { renderQsrReport, qsrReportFileName }, logo] = await Promise.all([import("jspdf"), import("@/lib/qsr-compass/report-pdf"), loadLogo()]);
      const doc = renderQsrReport(jsPDF, a, buildReport(a), { logoDataUrl: logo });
      doc.save(qsrReportFileName(a));
      track("qsr_compass_pdf", { sample: a.sample });
    } catch {
      setNotice({ tone: "bad", text: "The PDF couldn't be created. Please try again." });
    } finally {
      setPdfBusy(false);
    }
  };

  const done = [
    a.profile.audiences.length > 0 && a.profile.channels.length > 0 && Number.isFinite(a.profile.aov) && Number.isFinite(a.profile.budget),
    report.formats.some((f) => f.complete),
    report.sites.some((s) => s.score !== null),
    report.finance.ok,
    report.evidence.pct >= 60,
    a.experiments.length > 0,
    false,
  ];

  const props = { a, r: report, update, go };
  const tool = "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors";

  return (
    <div ref={topRef} className="scroll-mt-24">
      {/* Toolbar */}
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-2 shadow-sm">
        <button type="button" onClick={loadSample} className={cn(tool, "bg-electric/10 text-electric-deep hover:bg-electric/15")}>
          <Sparkles aria-hidden className="size-4" /> Load sample restaurant
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} className={cn(tool, "text-body hover:bg-section-tint hover:text-fg")}>
          <Upload aria-hidden className="size-4" /> Import
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => (importJson(e.target.files?.[0]), (e.target.value = ""))} />
        <button type="button" onClick={exportJson} className={cn(tool, "text-body hover:bg-section-tint hover:text-fg")}>
          <FileJson aria-hidden className="size-4" /> Export JSON
        </button>
        <button type="button" onClick={downloadPdf} disabled={pdfBusy} className={cn(tool, "text-body hover:bg-section-tint hover:text-fg disabled:opacity-60")}>
          {pdfBusy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />} PDF
        </button>
        <HoldToConfirm
          onConfirm={reset}
          confirmMessage="Clear this analysis and start again? Your saved copy on this device will be deleted."
          doneLabel="Cleared"
          className={cn(tool, "text-body hover:bg-danger/10 hover:text-danger")}
        >
          <RotateCcw aria-hidden className="size-4" /> Hold to reset
        </HoldToConfirm>
        <span className="ml-auto px-2 text-xs text-muted" aria-live="polite">
          {saved === "saved" ? (
            <span className="inline-flex items-center gap-1">
              <Check aria-hidden className="size-3.5 text-success" /> Saved on this device
            </span>
          ) : saved === "unavailable" ? (
            "Saving isn't available in this browser"
          ) : (
            ""
          )}
        </span>
      </div>

      {notice && (
        <Callout tone={notice.tone} className="mb-5">
          <span className="flex items-start justify-between gap-3">
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="shrink-0 text-xs text-muted hover:text-fg">
              Dismiss
            </button>
          </span>
        </Callout>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Stepper: sidebar on desktop, scrolling strip on phones */}
        <nav aria-label="Analysis steps" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="mb-3 hidden lg:block">
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-gradient-to-r from-electric to-aqua transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted">
              Step {step + 1} of {STEPS.length}
            </p>
          </div>
          <ol ref={stripRef} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
            {STEPS.map((s, i) => (
              <li key={s.title} className="shrink-0">
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === step ? "step" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                    i === step ? "bg-[#081427] text-white shadow-md" : "text-body hover:bg-white hover:text-fg",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
                      i === step ? "bg-gradient-to-br from-electric to-aqua text-white" : done[i] ? "bg-success/15 text-success" : "bg-white text-muted ring-1 ring-line",
                    )}
                  >
                    {done[i] && i !== step ? <Check aria-label="done" className="size-4" /> : i + 1}
                  </span>
                  <span className="whitespace-nowrap lg:whitespace-normal">{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-4 hidden text-xs leading-relaxed text-muted lg:block">Move between steps any time — nothing you enter is lost, and every result recalculates as you type.</p>
        </nav>

        <div className="min-w-0">
          {step === 0 && <ProfileStep {...props} />}
          {step === 1 && <FormatStep {...props} />}
          {step === 2 && <SitesStep {...props} />}
          {step === 3 && <FinanceStep {...props} />}
          {step === 4 && <RiskStep {...props} />}
          {step === 5 && <DemandStep {...props} />}
          {step === 6 && <ReportStep {...props} onPdf={downloadPdf} onExport={exportJson} pdfBusy={pdfBusy} />}

          <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
            <button type="button" onClick={() => go(step - 1)} disabled={step === 0} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-white px-4 py-2.5 text-sm font-medium text-fg hover:border-electric disabled:invisible">
              <ChevronLeft aria-hidden className="size-4" /> {step > 0 ? STEPS[step - 1]!.title : "Back"}
            </button>
            {step < STEPS.length - 1 && (
              <button type="button" onClick={() => go(step + 1)} className="inline-flex items-center gap-1.5 rounded-full bg-electric px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_24px_-8px_rgba(40,100,255,0.6)] hover:bg-electric-deep">
                {STEPS[step + 1]!.title} <ChevronRight aria-hidden className="size-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
