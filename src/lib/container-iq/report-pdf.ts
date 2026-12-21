/**
 * ContainerIQ — PDF loading report, drawn from the same PlanResult the app
 * shows (placement records are the single source of truth). jsPDF is passed in
 * so the browser can load it on demand and tests can use it directly.
 */
import type { jsPDF as JsPDF, jsPDFOptions } from "jspdf";
import { containerName, getPreset, kindOf, KIND_INFO } from "./containers";
import { money, type AdviceResult } from "./advisor";
import { cbmPerItem } from "./cbm";
import { assumptionsFor, DISCLAIMER, FIT_STATUS_TEXT, type PlanResult } from "./plan";
import { LOADING_GUIDE, ROUTE_TEXT } from "./guide";
import { containerMm, type UnplacedReason } from "./packing";
import { CARGO_CATEGORIES } from "./cargo";

type JsPDFCtor = new (options?: jsPDFOptions) => JsPDF;

const SLOTS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const INK = "#0b0b0b";
const MUTED = "#6b6a66";
const NAVY = "#081427";
const M = 14; // page margin, mm

/** Keep text inside the standard PDF font's character set. */
export const pdfText = (s: string) =>
  s
    .replace(/[—–]/g, "-")
    .replace(/→/g, "->")
    .replace(/↔/g, "<->")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

const n0 = (v: number) => Math.round(v).toLocaleString("en-IN");
const n1 = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const n2 = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cm = (mm: number) => n1(mm / 10);

export interface ReportOptions {
  logoDataUrl?: string;
  generatedLabel?: string;
  compress?: boolean;
  /** A rendered 3D image of this same plan (16:9). Adds a "3D view" page. */
  snapshot3d?: { dataUrl: string; format: "JPEG" | "PNG" };
  /** Add the pages to this document instead of starting a new one (multi-container reports). */
  doc?: JsPDF;
  /** Subtitle instead of "Container Loading Report" (e.g. "Container 2 of 3 - 20 ft"). */
  part?: string;
  /** Draw the page footers (default true; a multi-container report draws them once at the end). */
  footer?: boolean;
  /** Include the assumptions section (default true; a multi-container report has it once). */
  assumptions?: boolean;
}

export function renderReport(JsPDFClass: JsPDFCtor, r: PlanResult, opts: ReportOptions = {}) {
  const doc = opts.doc ?? new JsPDFClass({ unit: "mm", format: "a4", compress: opts.compress ?? true });
  if (opts.doc) doc.addPage("a4", "portrait");
  else doc.setProperties({ title: "LARA ContainerIQ - Loading Report", subject: "Preliminary container loading plan", author: "LARA Solutions", creator: "LARA ContainerIQ" });
  const W = () => doc.internal.pageSize.getWidth();
  const H = () => doc.internal.pageSize.getHeight();
  let y = M;

  const text = (s: string, x: number, yy: number, o: { size?: number; bold?: boolean; color?: string; align?: "left" | "center" | "right"; maxWidth?: number } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(o.size ?? 9);
    doc.setTextColor(o.color ?? INK);
    doc.text(pdfText(s), x, yy, { align: o.align ?? "left", ...(o.maxWidth ? { maxWidth: o.maxWidth } : {}) });
  };
  const wrapped = (s: string, x: number, maxWidth: number, o: { size?: number; color?: string; bold?: boolean; lineH?: number } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(o.size ?? 9);
    const lines = doc.splitTextToSize(pdfText(s), maxWidth) as string[];
    for (const line of lines) {
      ensure(o.lineH ?? 4.4);
      text(line, x, y, { size: o.size, color: o.color, bold: o.bold });
      y += o.lineH ?? 4.4;
    }
  };
  const ensure = (needed: number) => {
    if (y + needed > H() - 16) {
      doc.addPage("a4", "portrait");
      y = M;
    }
  };
  const heading = (s: string) => {
    ensure(12);
    y += 3;
    text(s, M, y, { size: 12, bold: true, color: NAVY });
    y += 2;
    doc.setDrawColor("#c3c2b7");
    doc.setLineWidth(0.2);
    doc.line(M, y, W() - M, y);
    y += 5;
  };
  /** Simple table with a header row; columns are [label, width mm, align]. */
  const table = (cols: [string, number, "left" | "right"][], rows: string[][], size = 8) => {
    const rowH = size * 0.55 + 1.6;
    const drawHeader = () => {
      doc.setFillColor("#eef2f8");
      doc.rect(M, y - rowH + 1.2, W() - 2 * M, rowH, "F");
      let x = M + 1.5;
      for (const [label, w, align] of cols) {
        text(label, align === "right" ? x + w - 3 : x, y, { size, bold: true, align });
        x += w;
      }
      y += rowH;
    };
    ensure(rowH * 2);
    drawHeader();
    for (const row of rows) {
      if (y + rowH > H() - 16) {
        doc.addPage(doc.internal.pageSize.getWidth() > doc.internal.pageSize.getHeight() ? "landscape" : "portrait");
        y = M + 4;
        drawHeader();
      }
      let x = M + 1.5;
      row.forEach((cell, i) => {
        const [, w, align] = cols[i]!;
        const clipped = doc.splitTextToSize(pdfText(cell), w - 3)[0] as string;
        text(clipped, align === "right" ? x + w - 3 : x, y, { size, align });
        x += w;
      });
      doc.setDrawColor("#e1e0d9");
      doc.setLineWidth(0.1);
      doc.line(M, y + 1.4, W() - M, y + 1.4);
      y += rowH;
    }
    y += 2;
  };

  // ── Page 1: header, disclaimer, summary, container, cargo ───────────────
  if (opts.logoDataUrl) {
    try {
      doc.addImage(opts.logoDataUrl, "PNG", M, y - 2, 24, 19);
    } catch {
      /* logo is optional */
    }
  }
  const tx = opts.logoDataUrl ? M + 29 : M;
  text("LARA ContainerIQ", tx, y + 5, { size: 18, bold: true, color: NAVY });
  text(opts.part ?? "Container Loading Report", tx, y + 11, { size: 11, color: "#2864ff" });
  text(`Smarter Loading. Better Utilization.  |  Generated ${opts.generatedLabel ?? new Date(r.generatedAt).toUTCString()}`, tx, y + 16.5, { size: 8, color: MUTED });
  y += 24;

  doc.setFillColor("#fff6e0");
  doc.setDrawColor("#fab219");
  doc.setLineWidth(0.4);
  doc.roundedRect(M, y, W() - 2 * M, 10, 1.5, 1.5, "FD");
  text(DISCLAIMER, M + 4, y + 6.3, { size: 9, bold: true, color: "#6b4a00" });
  y += 16;

  // KPI boxes
  const kpis: [string, string, string][] = [
    ["Fitting status", FIT_STATUS_TEXT[r.status], ""],
    ["Total cargo", `${n0(r.totals.units)} units`, `${n2(r.totals.cbm)} m3`],
    ["Total gross weight", `${n0(r.totals.weight)} kg`, `Max payload ${n0(r.container.maxPayload)} kg`],
    ["Placed / unplaced", `${n0(r.placedUnits)} / ${n0(r.unplacedUnits)} units`, `${n2(r.placedCbm)} m3 loaded`],
    ["Theoretical utilization", `${n1(r.theoreticalUtilization)}%`, "Total cargo CBM / internal CBM"],
    ["Actual loaded utilization", `${n1(r.actualUtilization)}%`, `Remaining approx. ${n2(r.remainingCbm)} m3`],
  ];
  const bw = (W() - 2 * M - 8) / 3;
  kpis.forEach(([label, value, sub], i) => {
    const bx = M + (i % 3) * (bw + 4);
    const by = y + Math.floor(i / 3) * 21;
    doc.setFillColor("#f4f7fd");
    doc.setDrawColor("#dfe6f2");
    doc.setLineWidth(0.2);
    doc.roundedRect(bx, by, bw, 18, 1.5, 1.5, "FD");
    text(label, bx + 3, by + 5, { size: 7.5, color: MUTED });
    text(doc.splitTextToSize(pdfText(value), bw - 6)[0] as string, bx + 3, by + 11, { size: i === 0 ? 9 : 11, bold: true, color: NAVY });
    if (sub) text(sub, bx + 3, by + 15.5, { size: 7, color: MUTED });
  });
  y += 46;

  heading("Container specifications");
  const kind = kindOf(r.container);
  const fr = kind === "flat_rack";
  const c = r.container;
  const dimsCell = `${n1(c.length)} x ${n1(c.width)} x ${n1(c.height)}`;
  if (kind === "dry")
    table(
      [
        ["Container", 52, "left"],
        ["Internal L x W x H (cm)", 46, "left"],
        ["Door W x H (cm)", 32, "left"],
        ["Internal volume", 26, "right"],
        ["Max payload", 26, "right"],
      ],
      [[containerName(r.presetId, c), dimsCell, `${n1(c.doorWidth)} x ${n1(c.doorHeight)}`, `${n2(r.internalCbm)} m3`, `${n0(c.maxPayload)} kg`]],
    );
  else if (kind === "open_top")
    table(
      [
        ["Container", 46, "left"],
        ["Internal L x W x H (cm)", 42, "left"],
        ["Door W x H (cm)", 28, "left"],
        ["Roof opening L x W (cm)", 40, "left"],
        ["Max payload", 26, "right"],
      ],
      [[containerName(r.presetId, c), dimsCell, `${n1(c.doorWidth)} x ${n1(c.doorHeight)}`, `${n1(c.roofLength ?? c.length)} x ${n1(c.roofWidth ?? c.width)}`, `${n0(c.maxPayload)} kg`]],
    );
  else
    table(
      [
        ["Container", 58, "left"],
        ["Length x deck width x end-wall height (cm)", 70, "left"],
        ["Max payload (spread evenly)", 54, "right"],
      ],
      [[containerName(r.presetId, c), dimsCell, `${n0(c.maxPayload)} kg`]],
    );
  if (kind !== "dry") {
    wrapped(`${KIND_INFO[kind].summary} Loaded: ${KIND_INFO[kind].loading}`, M, W() - 2 * M, { size: 8 });
    const limits = [
      c.allowOverHeight ? `over-height allowed up to ${n1(c.maxCargoHeight ?? c.height)} cm above the ${fr ? "deck" : "floor"}` : "over-height not allowed",
      fr ? (c.allowOverWidth ? `overhang allowed up to ${n1(c.maxOverhang ?? 0)} cm each side of the deck` : "overhang beyond the deck not allowed") : "",
    ].filter(Boolean);
    wrapped(`Out-of-gauge settings: ${limits.join("; ")}.`, M, W() - 2 * M, { size: 8 });
  }
  wrapped("Reference values vary by manufacturer, configuration, carrier and equipment condition. Confirm them for the actual container.", M, W() - 2 * M, { size: 7.5, color: MUTED });

  if (r.oog) {
    heading("Out-of-gauge cargo");
    table(
      [
        ["Cargo", 62, "left"],
        ["Units", 16, "right"],
        [`Above the ${fr ? "end walls" : "walls"} (cm)`, 36, "right"],
        ["Overhang each side (cm)", 34, "right"],
        ["Beyond 2.44 m width (cm)", 34, "right"],
      ],
      r.oog.items.map((o) => [o.name, n0(o.units), o.overHeight ? cm(o.overHeight) : "-", o.overhang ? cm(o.overhang) : "-", o.overWidth ? cm(o.overWidth) : "-"]),
    );
    wrapped("Book this cargo as out of gauge: it needs carrier approval and special stowage, and usually costs extra. Road and rail legs may need permits. Acceptance depends on the carrier, vessel and route.", M, W() - 2 * M, { size: 8 });
  }

  heading("Cargo summary");
  const placedBy = new Map<number, number>();
  for (const p of r.pack.placements) placedBy.set(p.cargoIndex, (placedBy.get(p.cargoIndex) ?? 0) + 1);
  table(
    [
      ["#", 7, "left"],
      ["Cargo / SKU", 38, "left"],
      ["Type", 18, "left"],
      ["L x W x H (cm)", 30, "left"],
      ["Qty", 12, "right"],
      ["kg/unit", 15, "right"],
      ["CBM", 16, "right"],
      ["Stacking", 18, "left"],
      ["Placed", 14, "right"],
      ["Unpl.", 14, "right"],
    ],
    r.items.flatMap((c, i) => {
      if (!c.quantity) return [];
      const placed = placedBy.get(i) ?? 0;
      const rule = r.stackRules[i]!;
      return [[
        String(i + 1),
        c.name,
        CARGO_CATEGORIES.find((k) => k.id === c.category)?.label.replace(" rectangular cargo", "") ?? c.category,
        `${n1(c.length)} x ${n1(c.width)} x ${n1(c.height)}`,
        n0(c.quantity),
        n1(c.weight),
        n2(cbmPerItem(c) * c.quantity),
        c.stackable ? `Up to ${rule.perStack}` : "No",
        n0(placed),
        n0(c.quantity - placed),
      ]];
    }),
  );
  wrapped(`Totals: ${n0(r.totals.units)} units, ${n2(r.totals.cbm)} m3, ${n0(r.totals.weight)} kg. Rotation: ${r.items.flatMap((c, i) => (c.quantity ? [`${i + 1} ${c.rotate ? "allowed" : "not allowed"}`] : [])).join(", ")}.`, M, W() - 2 * M, {
    size: 8,
    color: MUTED,
  });

  const present = r.items.map((c, i) => ({ c, i })).filter((x) => x.c.quantity > 0);
  const legend = () => {
    text("Legend", M, y, { size: 9, bold: true, color: NAVY });
    y += 5;
    const colW = (W() - 2 * M) / 3;
    present.forEach(({ c, i }, n) => {
      const lx = M + (n % 3) * colW;
      const ly = y + Math.floor(n / 3) * 5.5;
      doc.setFillColor(SLOTS[i % SLOTS.length]!);
      doc.rect(lx, ly - 3, 4, 4, "F");
      text(`${i + 1}. ${c.name} - ${n0(placedBy.get(i) ?? 0)} of ${n0(c.quantity)} placed`, lx + 6, ly, { size: 7.5 });
    });
    y += Math.ceil(present.length / 3) * 5.5 + 4;
  };

  // ── 3D view (landscape), when the browser could render one ──────────────
  if (opts.snapshot3d && r.placedUnits > 0) {
    try {
      doc.addPage("a4", "landscape");
      y = M;
      heading("Loading plan - 3D view");
      const legendH = 9 + Math.ceil(present.length / 3) * 5.5;
      const maxW = W() - 2 * M;
      const maxH = H() - y - 16 - legendH - 10;
      const iw = Math.min(maxW, (maxH * 16) / 9);
      const ih = (iw * 9) / 16;
      const ix = M + (maxW - iw) / 2;
      doc.setDrawColor("#dfe3ea");
      doc.setLineWidth(0.2);
      doc.addImage(opts.snapshot3d.dataUrl, opts.snapshot3d.format, ix, y, iw, ih);
      doc.rect(ix, y, iw, ih, "S");
      y += ih + 5;
      text(`Drawn from the same placement records as the top view and the coordinate table. ${kindOf(r.container) === "flat_rack" ? "Front end on the left, rear end on the right" : "Front wall on the left, open doors on the right"}; grid squares are 1 m.${r.oog ? " Dashed amber = standard envelope." : ""}`, M, y, { size: 7, color: MUTED });
      y += 7;
      legend();
    } catch {
      /* the 3D page is optional */
    }
  }

  // ── Page 2 (landscape): scaled diagram, legend, weight ──────────────────
  doc.addPage("a4", "landscape");
  y = M;
  heading("Loading plan - top view (to scale)");
  const d = containerMm(r.container);
  const ov = Math.max(0, ...r.pack.stacks.map((st) => Math.max(-st.y, st.y + st.ly - d.W)));
  const availW = W() - 2 * M - 14;
  const s = Math.min(availW / d.L, 70 / (d.W + 2 * ov));
  const ox = M + 8;
  const oy = y + 6 + ov * s;
  text(`Right side (seen from the ${fr ? "rear end" : "doors"})`, ox + (d.L * s) / 2, oy - ov * s - 2, { size: 7, color: MUTED, align: "center" });
  doc.setFillColor(fr ? "#f3ead8" : "#f1f5fb");
  doc.setDrawColor(NAVY);
  doc.setLineWidth(fr ? 0.25 : 0.5);
  doc.rect(ox, oy, d.L * s, d.W * s, "FD");
  if (kind === "open_top") {
    doc.setLineDashPattern([1.2, 1], 0);
    doc.setLineWidth(0.25);
    doc.rect(ox + ((d.L - d.roofL) / 2) * s, oy + ((d.W - d.roofW) / 2) * s, d.roofL * s, d.roofW * s, "S");
    doc.setLineDashPattern([], 0);
  }
  for (const st of r.pack.stacks) {
    const fill = SLOTS[st.cargoIndex % SLOTS.length]!;
    doc.setFillColor(fill);
    doc.setDrawColor("#ffffff");
    doc.setLineWidth(st.cargoIndex >= SLOTS.length ? 0.6 : 0.25);
    doc.rect(ox + st.x * s, oy + st.y * s, st.lx * s, st.ly * s, "FD");
    const wmm = st.lx * s;
    const hmm = st.ly * s;
    const label = `${st.cargoIndex + 1}${st.units > 1 ? ` x${st.units}` : ""}`;
    if (wmm > 5 && hmm > 3.5) text(label, ox + st.x * s + wmm / 2, oy + st.y * s + hmm / 2 + 1.1, { size: wmm > 9 ? 6.5 : 5, color: fill === "#eda100" ? INK : "#ffffff", align: "center", bold: true });
    if (st.y < 0 || st.y + st.ly > d.W) {
      doc.setDrawColor("#d48a00");
      doc.setLineWidth(0.5);
      doc.setLineDashPattern([1.2, 0.8], 0);
      doc.rect(ox + st.x * s, oy + st.y * s, st.lx * s, st.ly * s, "S");
      doc.setLineDashPattern([], 0);
    }
  }
  if (fr) {
    doc.setDrawColor("#46566f");
    doc.setLineWidth(1.6);
    doc.line(ox, oy, ox, oy + d.W * s);
    doc.line(ox + d.L * s, oy, ox + d.L * s, oy + d.W * s);
    text("REAR", ox + d.L * s + 3.5, oy + (d.W * s) / 2, { size: 7, bold: true, color: "#46566f" });
  } else {
    doc.setDrawColor("#2864ff");
    doc.setLineWidth(1.4);
    doc.line(ox + d.L * s, oy, ox + d.L * s, oy + d.W * s);
    text("DOORS", ox + d.L * s + 3.5, oy + (d.W * s) / 2, { size: 7, bold: true, color: "#2864ff" });
  }
  text("FRONT", ox - 7.5, oy + (d.W * s) / 2, { size: 6.5, color: MUTED });
  if (r.weight.com) {
    const cx = ox + r.weight.com.x * s;
    const cy = oy + r.weight.com.y * s;
    doc.setFillColor("#ffffff");
    doc.setDrawColor(NAVY);
    doc.setLineWidth(0.4);
    doc.circle(cx, cy, 1.8, "FD");
    doc.line(cx - 3, cy, cx + 3, cy);
    doc.line(cx, cy - 3, cx, cy + 3);
  }
  y = oy + d.W * s + ov * s + 5;
  text(`Left side  |  Scale: 1 m = ${n1(1000 * s)} mm  |  Circle with cross = cargo centre of mass  |  "x5" = stack of 5 units${ov ? "  |  Amber dashed = overhangs the deck" : ""}${kind === "open_top" ? "  |  Dashed rectangle = roof opening" : ""}`, ox, y, { size: 7, color: MUTED });
  y += 7;

  legend();

  heading("Weight distribution (preliminary)");
  if (r.weight.com) {
    table(
      [
        ["Zone", 60, "left"],
        ["Weight", 40, "right"],
        ["Share of placed weight", 50, "right"],
      ],
      [
        ...r.weight.zones.map((z) => [z.label, `${n0(z.kg)} kg`, `${n1(z.pct)}%`]),
        [`Left side (seen from the ${fr ? "rear end" : "doors"})`, `${n0(r.weight.sides.leftKg)} kg`, `${n1(r.weight.sides.leftPct)}%`],
        ["Right side", `${n0(r.weight.sides.rightKg)} kg`, `${n1(r.weight.sides.rightPct)}%`],
      ],
    );
    const lat = r.weight.comLateralOffset!;
    wrapped(
      `Centre of mass: ${n2(r.weight.com.x / 1000)} m from the ${fr ? "front end" : "front wall"} (${n1(r.weight.comLengthPct!)}% of the length; container centre ${n2(d.L / 2000)} m), ${Math.abs(lat) < 5 ? "on the centreline" : `${cm(Math.abs(lat))} cm ${lat > 0 ? "left" : "right"} of centre`}, ${n2(r.weight.com.z / 1000)} m above the ${fr ? "deck" : "floor"}. Placed weight: ${n0(r.weight.totalKg)} kg. Peak load per metre of length: ${n0(r.weight.lineLoad.peakKgPerM)} kg/m${r.weight.lineLoad.evenKgPerM ? ` (payload spread evenly: ${n0(r.weight.lineLoad.evenKgPerM)} kg/m)` : ""}.`,
      M,
      W() - 2 * M,
      { size: 8.5 },
    );
    wrapped("Geometric distribution only - not an axle-load, floor-rating, structural, stability or cargo-securing assessment.", M, W() - 2 * M, { size: 7.5, color: MUTED });
  } else {
    wrapped("No cargo was placed, so there is no weight distribution.", M, W() - 2 * M);
  }

  // ── Coordinates, messages, assumptions (portrait) ───────────────────────
  doc.addPage("a4", "portrait");
  y = M;
  heading("Stack positions and loading order");
  wrapped(`x = distance from the ${fr ? "front end" : "front wall"}, y = distance from the right-hand ${fr ? "deck edge (seen from the rear end; negative = overhangs the deck)" : "wall (seen from the doors)"}, both to the stack's corner. Each stack holds identical units resting exactly on each other.`, M, W() - 2 * M, {
    size: 7.5,
    color: MUTED,
  });
  y += 1;
  table(
    [
      ["Stack", 12, "left"],
      ["#", 7, "left"],
      ["Cargo", 40, "left"],
      ["x (cm)", 17, "right"],
      ["y (cm)", 17, "right"],
      ["Footprint (cm)", 28, "left"],
      ["Turned", 13, "left"],
      ["Layers", 13, "right"],
      ["Height", 15, "right"],
      ["kg", 14, "right"],
      ["Order", 16, "right"],
    ],
    r.pack.stacks.map((st) => [
      String(st.id),
      String(st.cargoIndex + 1),
      st.name,
      cm(st.x),
      cm(st.y),
      `${cm(st.lx)} x ${cm(st.ly)}`,
      st.rotated ? "90 deg" : "-",
      String(st.units),
      cm(st.units * st.unitHeight),
      n0(st.units * st.unitWeight),
      st.units > 1 ? `${st.firstSequence}-${st.firstSequence + st.units - 1}` : String(st.firstSequence),
    ]),
    7.5,
  );

  if (r.pack.unplaced.length) {
    heading("Unplaced cargo");
    table(
      [
        ["Cargo", 70, "left"],
        ["Units", 20, "right"],
        ["Reason", 90, "left"],
      ],
      r.pack.unplaced.map((u) => [u.name, n0(u.count), UNPLACED_LABEL[u.reason]]),
    );
  }

  heading(`How to load this ${kind === "dry" ? "container" : KIND_INFO[kind].label.toLowerCase()}`);
  LOADING_GUIDE[kind].forEach((step, n) => wrapped(`${n + 1}. ${step}`, M, W() - 2 * M, { size: 8.5 }));
  const routeRows = r.items.map((it, i) => (r.routes[i] ? [`${i + 1}. ${it.name}`, ROUTE_TEXT[r.routes[i]!]] : null)).filter((x): x is string[] => x !== null);
  if (routeRows.length && kind !== "dry") {
    y += 1;
    table(
      [
        ["Cargo", 60, "left"],
        ["How it goes in", 122, "left"],
      ],
      routeRows,
      8,
    );
  }
  wrapped("General good practice, not a certified cargo-securing plan. Lashing ratings vary by container - check the markings and follow the carrier's rules.", M, W() - 2 * M, { size: 7.5, color: MUTED });

  heading("Warnings");
  if (r.warnings.length) for (const w of r.warnings) wrapped(`${w.level === "warning" ? "! " : "i "}${w.text}`, M, W() - 2 * M, { size: 8.5 });
  else wrapped("No warnings for this plan.", M, W() - 2 * M, { size: 8.5 });

  if (r.recommendations.length) {
    heading("Recommendations");
    for (const rec of r.recommendations) wrapped(`- ${rec.text}`, M, W() - 2 * M, { size: 8.5 });
  }

  heading("How this plan was chosen");
  for (const st of r.strategies)
    wrapped(`${st.chosen ? "[chosen] " : ""}${st.label}: ${n0(st.placedUnits)} units, ${n2(st.placedCbm)} m3, ${n1(st.usedLengthCm)} cm of length used.`, M, W() - 2 * M, { size: 8 });
  wrapped("Best = most cargo volume placed, then most units, then the shortest used length. Not placing everything is not proof that no arrangement exists.", M, W() - 2 * M, { size: 7.5, color: MUTED });

  if (opts.assumptions !== false) {
    heading("Assumptions and limitations");
    for (const a of assumptionsFor(r.container)) wrapped(`- ${a}`, M, W() - 2 * M, { size: 8 });
    y += 2;
    wrapped(
      "Verify container dimensions, payload limits, stacking strength, floor loading, cargo securing, weight distribution and applicable transport requirements with a qualified professional before loading or shipping.",
      M,
      W() - 2 * M,
      { size: 8, bold: true },
    );
  }

  if (opts.footer !== false) drawFooters(doc);
  return doc;
}

/** Footer with the disclaimer and page numbers on every page. */
export function drawFooters(doc: JsPDF) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    doc.setDrawColor("#e1e0d9");
    doc.setLineWidth(0.2);
    doc.line(M, ph - 11, pw - M, ph - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(MUTED);
    doc.text(pdfText(`LARA Solutions | www.larasolutions.co.in | ${DISCLAIMER}`), M, ph - 6.5);
    doc.text(`Page ${i} of ${pages}`, pw - M, ph - 6.5, { align: "right" });
  }
}

export const UNPLACED_LABEL: Record<UnplacedReason, string> = {
  space: "No space left with the current loading strategy",
  payload: "Would exceed the maximum payload",
  too_tall: "Taller than the allowed height",
  door_height: "Taller than the door opening",
  too_long: "Longer than the usable length",
  too_wide: "Wider than the allowed width",
  door_width: "Too wide for the door opening",
  opening: "Too big for the door and the roof opening",
  too_heavy: "One unit is heavier than the payload",
};

export const reportFileName = (r: PlanResult) => `LARA-ContainerIQ-report-${r.generatedAt.slice(0, 10)}.pdf`;

/** Drawing helpers for a page flow (used by the container-mix summary). */
function writer(doc: JsPDF) {
  const W = () => doc.internal.pageSize.getWidth();
  const H = () => doc.internal.pageSize.getHeight();
  const cur = { y: M };
  const text = (s: string, x: number, yy: number, o: { size?: number; bold?: boolean; color?: string; align?: "left" | "center" | "right" } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(o.size ?? 9);
    doc.setTextColor(o.color ?? INK);
    doc.text(pdfText(s), x, yy, { align: o.align ?? "left" });
  };
  const ensure = (needed: number) => {
    if (cur.y + needed > H() - 16) {
      doc.addPage("a4", "portrait");
      cur.y = M;
    }
  };
  const wrapped = (s: string, o: { size?: number; color?: string; bold?: boolean; lineH?: number; indent?: number } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(o.size ?? 9);
    const x = M + (o.indent ?? 0);
    for (const line of doc.splitTextToSize(pdfText(s), W() - M - x) as string[]) {
      ensure(o.lineH ?? 4.4);
      text(line, x, cur.y, { size: o.size, color: o.color, bold: o.bold });
      cur.y += o.lineH ?? 4.4;
    }
  };
  const heading = (s: string) => {
    ensure(12);
    cur.y += 3;
    text(s, M, cur.y, { size: 12, bold: true, color: NAVY });
    cur.y += 2;
    doc.setDrawColor("#c3c2b7");
    doc.setLineWidth(0.2);
    doc.line(M, cur.y, W() - M, cur.y);
    cur.y += 5;
  };
  const table = (cols: [string, number, "left" | "right"][], rows: string[][], size = 8) => {
    const rowH = size * 0.55 + 1.6;
    const header = () => {
      doc.setFillColor("#eef2f8");
      doc.rect(M, cur.y - rowH + 1.2, W() - 2 * M, rowH, "F");
      let x = M + 1.5;
      for (const [label, w, align] of cols) {
        text(label, align === "right" ? x + w - 3 : x, cur.y, { size, bold: true, align });
        x += w;
      }
      cur.y += rowH;
    };
    ensure(rowH * 2);
    header();
    for (const row of rows) {
      if (cur.y + rowH > H() - 16) {
        doc.addPage("a4", "portrait");
        cur.y = M + 4;
        header();
      }
      let x = M + 1.5;
      row.forEach((cell, i) => {
        const [, w, align] = cols[i]!;
        text(doc.splitTextToSize(pdfText(cell), w - 3)[0] as string, align === "right" ? x + w - 3 : x, cur.y, { size, align });
        x += w;
      });
      doc.setDrawColor("#e1e0d9");
      doc.setLineWidth(0.1);
      doc.line(M, cur.y + 1.4, W() - M, cur.y + 1.4);
      cur.y += rowH;
    }
    cur.y += 2;
  };
  return { cur, W, text, ensure, wrapped, heading, table };
}

const TAG_LABEL: Record<AdviceResult["options"][number]["tag"], string> = { recommended: "Recommended", fewest: "Fewest containers", single: "One container type", alternative: "Another option" };

/**
 * Container-mix report: a summary of the chosen option (and the others compared),
 * then each container's full loading report, with one set of page numbers.
 */
export function renderFleetReport(
  JsPDFClass: JsPDFCtor,
  a: AdviceResult,
  optionIdx: number,
  opts: { logoDataUrl?: string; generatedLabel?: string; compress?: boolean; snapshots?: (ReportOptions["snapshot3d"] | undefined)[] } = {},
) {
  const o = a.options[optionIdx] ?? a.options[0];
  if (!o) throw new Error("No container option to report.");
  const doc = new JsPDFClass({ unit: "mm", format: "a4", compress: opts.compress ?? true });
  doc.setProperties({ title: "LARA ContainerIQ - Container Mix Report", subject: "Preliminary container selection and loading plans", author: "LARA Solutions", creator: "LARA ContainerIQ" });
  const w = writer(doc);
  const { cur, text, wrapped, heading, table } = w;
  const currency = a.settings.currency;

  if (opts.logoDataUrl) {
    try {
      doc.addImage(opts.logoDataUrl, "PNG", M, cur.y - 2, 24, 19);
    } catch {
      /* logo is optional */
    }
  }
  const tx = opts.logoDataUrl ? M + 29 : M;
  text("LARA ContainerIQ", tx, cur.y + 5, { size: 18, bold: true, color: NAVY });
  text("Container Mix Report", tx, cur.y + 11, { size: 11, color: "#2864ff" });
  text(`Smarter Loading. Better Utilization.  |  Generated ${opts.generatedLabel ?? new Date(a.generatedAt).toUTCString()}`, tx, cur.y + 16.5, { size: 8, color: MUTED });
  cur.y += 24;
  doc.setFillColor("#fff6e0");
  doc.setDrawColor("#fab219");
  doc.setLineWidth(0.4);
  doc.roundedRect(M, cur.y, w.W() - 2 * M, 10, 1.5, 1.5, "FD");
  text(DISCLAIMER, M + 4, cur.y + 6.3, { size: 9, bold: true, color: "#6b4a00" });
  cur.y += 16;

  const kpis: [string, string, string][] = [
    [o.tag === "recommended" ? "Recommended containers" : `Chosen option (${TAG_LABEL[o.tag].toLowerCase()})`, o.label, `${o.containerCount} container${o.containerCount === 1 ? "" : "s"}, ${o.teu} TEU`],
    ["Total cargo", `${n0(o.units)} units`, `${n2(o.cargoCbm)} m3 of ${n2(o.capacityCbm)} m3 container space`],
    ["Space used", `${n1(o.utilization)}%`, "Cargo volume / internal volume"],
    ["Total gross weight", `${n0(o.weight)} kg`, `Payload of these containers ${n0(o.payload)} kg`],
    ["At your rates", o.cost !== null ? money(o.cost, currency) : "-", o.cost !== null ? "Your own freight rates" : "No rates entered"],
    ["Ranked by", a.costBasis === "rates" ? "Your freight rates" : "Container space (TEU)", a.costBasis === "rates" ? "Then fewest containers" : "Then fewest containers"],
  ];
  const bw = (w.W() - 2 * M - 8) / 3;
  kpis.forEach(([label, value, sub], i) => {
    const bx = M + (i % 3) * (bw + 4);
    const by = cur.y + Math.floor(i / 3) * 21;
    doc.setFillColor("#f4f7fd");
    doc.setDrawColor("#dfe6f2");
    doc.setLineWidth(0.2);
    doc.roundedRect(bx, by, bw, 18, 1.5, 1.5, "FD");
    text(label, bx + 3, by + 5, { size: 7.5, color: MUTED });
    text(doc.splitTextToSize(pdfText(value), bw - 6)[0] as string, bx + 3, by + 11, { size: value.length > 22 ? 9 : 11, bold: true, color: NAVY });
    text(doc.splitTextToSize(pdfText(sub), bw - 6)[0] as string, bx + 3, by + 15.5, { size: 7, color: MUTED });
  });
  cur.y += 46;

  heading("Containers in this option");
  table(
    [
      ["#", 8, "left"],
      ["Container", 58, "left"],
      ["Units", 18, "right"],
      ["CBM", 20, "right"],
      ["Weight (kg)", 26, "right"],
      ["Full", 16, "right"],
      ["Notes", 36, "left"],
    ],
    o.containers.map((c, k) => [
      String(k + 1),
      getPreset(c.presetId).name.replace(/ \(.*\)$/, ""),
      n0(c.plan.totals.units),
      n2(c.plan.totals.cbm),
      n0(c.plan.totals.weight),
      `${n1(c.plan.actualUtilization)}%`,
      c.plan.oog ? "Out of gauge" : c.special ? "Special cargo" : "",
    ]),
  );
  const placedNames = (k: number) =>
    o.containers[k]!.plan.items
      .map((it, i) => (it.quantity ? `${i + 1}. ${it.name} x ${n0(it.quantity)}` : ""))
      .filter(Boolean)
      .join(", ");
  o.containers.forEach((_, k) => wrapped(`Container ${k + 1}: ${placedNames(k)}`, { size: 7.5, color: MUTED }));

  heading(o.tag === "recommended" ? "Why this option" : "About this option");
  for (const r of o.reasons) wrapped(`- ${r}`, { size: 8.5 });

  if (a.options.length > 1) {
    heading("Options compared");
    table(
      [
        ["", 30, "left"],
        ["Containers", 64, "left"],
        ["Count", 14, "right"],
        ["TEU", 12, "right"],
        ["Space used", 22, "right"],
        ["At your rates", 40, "right"],
      ],
      a.options.map((x) => [x.tag === "single" && x.containers.some((c) => c.special) ? "One closed type" : TAG_LABEL[x.tag], x.label, String(x.containerCount), String(x.teu), `${n1(x.utilization)}%`, x.cost !== null ? money(x.cost, currency) : "-"]),
    );
  }

  if (a.special.length) {
    heading("Cargo that needs an open top or flat rack");
    table(
      [
        ["Cargo", 46, "left"],
        ["Units", 14, "right"],
        ["Planned in", 40, "left"],
        ["Why", 82, "left"],
      ],
      a.special.map((x) => [x.name, n0(x.units), getPreset(x.presetId).shortName, x.why]),
    );
  }
  if (a.unplaceable.length) {
    heading("Not included - no container in the planner can take it");
    for (const u of a.unplaceable) wrapped(`- ${u.name} (${n0(u.units)} units): ${u.reason}`, { size: 8.5 });
  }
  if (a.notes.length) {
    heading("Good to know");
    for (const n of a.notes) wrapped(`- ${n}`, { size: 8.5 });
  }

  heading("How the containers were chosen");
  wrapped(
    `ContainerIQ tried mixes of ${a.settings.types.map((t) => getPreset(t).shortName).join(", ")} containers and packed the actual cargo into each one, filling the largest container first. Mixes were ranked ${a.costBasis === "rates" ? "by your own freight rates" : "by container space (TEU)"}, then by the fewest containers. Cargo that doesn't fit a closed container was planned in an open top or flat rack with the out-of-gauge settings it needs. ${a.complete ? "" : "The search stopped early because the shipment is very large, so a slightly better mix may exist. "}This is a heuristic search: a mix it couldn't fill is not proof that no arrangement exists.`,
    { size: 8.5 },
  );
  heading("Assumptions and limitations");
  const kinds = [...new Set(o.containers.map((c) => kindOf(c.spec)))];
  for (const k of kinds) for (const x of assumptionsFor({ kind: k })) wrapped(`- ${kinds.length > 1 ? `${KIND_INFO[k].label}: ` : ""}${x}`, { size: 8 });
  wrapped("Freight costs depend on your forwarder or carrier. ContainerIQ only uses rates you enter; it does not look up prices.", { size: 8 });
  cur.y += 2;
  wrapped(
    "Verify container dimensions, payload limits, stacking strength, floor loading, cargo securing, weight distribution and applicable transport requirements with a qualified professional before loading or shipping.",
    { size: 8, bold: true },
  );

  // Each container's full loading report.
  o.containers.forEach((c, k) =>
    renderReport(JsPDFClass, c.plan, {
      doc,
      part: `Container ${k + 1} of ${o.containerCount} - ${getPreset(c.presetId).name.replace(/ \(.*\)$/, "")}`,
      logoDataUrl: opts.logoDataUrl,
      generatedLabel: opts.generatedLabel,
      snapshot3d: opts.snapshots?.[k],
      footer: false,
      assumptions: false,
    }),
  );
  drawFooters(doc);
  return doc;
}

export const fleetReportFileName = (a: AdviceResult) => `LARA-ContainerIQ-container-mix-${a.generatedAt.slice(0, 10)}.pdf`;
