/**
 * QSR Decision Report as a PDF, drawn from the same Report object the
 * dashboard shows. jsPDF is passed in so the browser loads it on demand and
 * tests can use it directly.
 */
import type { jsPDF as JsPDF, jsPDFOptions } from "jspdf";
import { breakEvenSeries, SCENARIO_LABEL, type ScenarioKey } from "./finance";
import { FIT_STATUS_LABEL } from "./formats";
import { BAND_LABEL } from "./sites";
import { CRITERIA, CRITERION_ORDER, DAYPARTS, DAYPART_ORDER, EXPERIMENTS, FORMATS } from "./options";
import { VERDICT_LABEL } from "./nogo";
import { DISCLAIMER, type Report } from "./report";
import { SAMPLE_NOTICE } from "./sample";
import type { Analysis } from "./types";

type JsPDFCtor = new (options?: jsPDFOptions) => JsPDF;

const INK = "#0b1730";
const MUTED = "#5f6880";
const NAVY = "#081427";
const BLUE = "#2864ff";
const ORANGE = "#e86a1f";
const LINE = "#d9dee8";
const GOOD = "#0f9f6e";
const WARN = "#b77900";
const BAD = "#d6363b";
const M = 14;

/** Standard PDF fonts can't draw ₹ or typographic symbols. */
export const pdfText = (s: string) =>
  s
    .replace(/₹/g, "Rs ")
    .replace(/[—–]/g, "-")
    .replace(/→/g, "->")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/±/g, "+/-")
    .replace(/×/g, "x")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/…/g, "...")
    .replace(/·/g, "-")
    .replace(/[^\x20-\x7E\n]/g, "");

const rs = (v: number) => (Number.isFinite(v) ? `${v < 0 ? "-" : ""}Rs ${Math.abs(Math.round(v)).toLocaleString("en-IN")}` : "-");
const be = (b: Report["finance"]["breakEven"]) => (b.kind === "orders" ? `${Math.ceil(b.perDay)} / day` : b.kind === "zero" ? "0 / day" : "Not reachable");

export function renderQsrReport(JsPDFClass: JsPDFCtor, a: Analysis, r: Report, opts: { logoDataUrl?: string; compress?: boolean } = {}) {
  const doc = new JsPDFClass({ unit: "mm", format: "a4", compress: opts.compress ?? true });
  doc.setProperties({ title: "LARA QSR Compass - QSR Decision Report", subject: "Preliminary QSR location and feasibility analysis", author: "LARA Solutions", creator: "LARA QSR Compass" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const CW = W - 2 * M;
  let y = M;

  const font = (size: number, bold = false, color = INK) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
  };
  const ensure = (h: number) => {
    if (y + h > H - 16) {
      doc.addPage();
      y = M;
    }
  };
  const para = (s: string, o: { size?: number; color?: string; bold?: boolean; x?: number; w?: number; lh?: number } = {}) => {
    font(o.size ?? 9, o.bold, o.color ?? INK);
    const lines = doc.splitTextToSize(pdfText(s), o.w ?? CW) as string[];
    const lh = o.lh ?? (o.size ?? 9) * 0.48;
    for (const line of lines) {
      ensure(lh);
      doc.text(line, o.x ?? M, y);
      y += lh;
    }
  };
  const bullets = (items: string[], color = INK) => {
    for (const it of items) {
      font(9, false, color);
      const lines = doc.splitTextToSize(pdfText(it), CW - 5) as string[];
      ensure(lines.length * 4.3);
      doc.text("-", M + 1, y);
      lines.forEach((l, i) => doc.text(l, M + 5, y + i * 4.3));
      y += lines.length * 4.3 + 0.6;
    }
  };
  let section = 0;
  const heading = (t: string) => {
    ensure(16);
    y += 3;
    section++;
    doc.setFillColor(BLUE);
    doc.rect(M, y - 4, 1.4, 6, "F");
    font(13, true, NAVY);
    doc.text(pdfText(`${section}. ${t}`), M + 4, y + 0.6);
    y += 7;
  };
  const sub = (t: string) => {
    ensure(9);
    y += 1;
    font(10, true, INK);
    doc.text(pdfText(t), M, y);
    y += 5;
  };
  const table = (cols: { h: string; w: number; align?: "left" | "right" }[], rows: string[][], o: { colors?: (string | undefined)[][] } = {}) => {
    const total = cols.reduce((s, c) => s + c.w, 0);
    const ws = cols.map((c) => (c.w / total) * CW);
    const wAt = (i: number) => ws[i] ?? 0;
    const drawHead = () => {
      ensure(8);
      doc.setFillColor("#eef2f9");
      doc.rect(M, y - 4, CW, 6.5, "F");
      font(7.5, true, MUTED);
      let x = M;
      cols.forEach((c, i) => {
        doc.text(pdfText(c.h), c.align === "right" ? x + wAt(i) - 1.5 : x + 1.5, y, { align: c.align === "right" ? "right" : "left" });
        x += wAt(i);
      });
      y += 5;
    };
    drawHead();
    rows.forEach((row, ri) => {
      // Measure in the weight each cell is drawn in (first column is bold).
      const cells = row.map((cell, i) => {
        font(8, i === 0);
        return doc.splitTextToSize(pdfText(cell), wAt(i) - 3) as string[];
      });
      const h = Math.max(...cells.map((c) => c.length)) * 3.7 + 2;
      if (y + h > H - 16) {
        doc.addPage();
        y = M;
        drawHead();
      }
      let x = M;
      cells.forEach((lines, i) => {
        font(8, i === 0, o.colors?.[ri]?.[i] ?? INK);
        const al = cols[i]?.align === "right" ? "right" : "left";
        lines.forEach((l, li) => doc.text(l, al === "right" ? x + wAt(i) - 1.5 : x + 1.5, y + li * 3.7, { align: al }));
        x += wAt(i);
      });
      y += h;
      doc.setDrawColor(LINE);
      doc.setLineWidth(0.2);
      doc.line(M, y - 2.6, M + CW, y - 2.6);
    });
    y += 2;
  };

  // ---- Cover band ---------------------------------------------------------
  doc.setFillColor(NAVY);
  doc.rect(0, 0, W, 46, "F");
  if (opts.logoDataUrl) {
    try {
      doc.addImage(opts.logoDataUrl, "PNG", M, 7, 30, 15);
    } catch {
      /* logo optional */
    }
  }
  font(8, true, "#9fc1ff");
  doc.text("LARA QSR COMPASS", W - M, 12, { align: "right" });
  font(19, true, "#ffffff");
  doc.text("Your QSR Expansion Intelligence Report", M, 32);
  font(9, false, "#c9d6f2");
  doc.text(pdfText(`${r.businessName || "Your QSR"} - ${r.category}${r.city ? ` - ${r.city}` : ""} - ${r.date}`), M, 39);
  y = 54;
  if (a.sample) {
    doc.setFillColor("#fff4dc");
    const lines = doc.splitTextToSize(pdfText(SAMPLE_NOTICE), CW - 6) as string[];
    doc.rect(M, y - 4, CW, lines.length * 4 + 4, "F");
    para(SAMPLE_NOTICE, { size: 8.5, color: "#7a4f00", x: M + 3, w: CW - 6, lh: 4 });
    y += 3;
  }

  // ---- Verdict + KPIs ------------------------------------------------------
  const vColor = r.nogo.verdict === "proceed" ? GOOD : r.nogo.verdict === "evidence" ? WARN : BAD;
  ensure(18);
  doc.setDrawColor(vColor);
  doc.setLineWidth(0.6);
  const vLines = doc.splitTextToSize(pdfText(r.nogo.headline), CW - 8) as string[];
  const vh = 9 + vLines.length * 4.2;
  doc.roundedRect(M, y - 4, CW, vh, 2, 2, "S");
  font(11, true, vColor);
  doc.text(pdfText(VERDICT_LABEL[r.nogo.verdict].toUpperCase()), M + 4, y + 1.5);
  font(9, false, INK);
  vLines.forEach((l, i) => doc.text(l, M + 4, y + 6.5 + i * 4.2));
  y += vh + 3;

  const kw = (CW - 6) / 3;
  r.kpis.forEach((k, i) => {
    const col = i % 3;
    if (col === 0) ensure(22);
    const x = M + col * (kw + 3);
    doc.setFillColor("#f4f7fc");
    doc.roundedRect(x, y - 4, kw, 20, 1.5, 1.5, "F");
    font(7, true, MUTED);
    doc.text(pdfText(k.label.toUpperCase()), x + 3, y);
    font(10.5, true, INK);
    doc.text(doc.splitTextToSize(pdfText(k.value), kw - 6)[0] as string, x + 3, y + 5.5);
    font(7, false, MUTED);
    (doc.splitTextToSize(pdfText(k.note), kw - 6) as string[]).slice(0, 2).forEach((l, li) => doc.text(l, x + 3, y + 10 + li * 3.2));
    if (col === 2 || i === r.kpis.length - 1) y += 23;
  });

  // ---- 1. Executive summary -----------------------------------------------
  heading("Executive summary");
  for (const s of r.summary) {
    para(s, { lh: 4.4 });
    y += 1.5;
  }

  // ---- 2. FormatFit --------------------------------------------------------
  heading("FormatFit comparison");
  if (r.preferred) para(`Preferred format on these assumptions: ${r.preferred.name}. ${r.preferred.reasons[0] ?? ""}`, { lh: 4.4 });
  y += 1;
  table(
    [
      { h: "Format", w: 26 },
      { h: "Status", w: 26 },
      { h: "Fixed / month", w: 17, align: "right" },
      { h: "Setup", w: 15, align: "right" },
      { h: "Contrib. / order", w: 15, align: "right" },
      { h: "Break-even", w: 15, align: "right" },
      { h: "Capacity", w: 12, align: "right" },
      { h: "Payback", w: 12, align: "right" },
    ],
    r.formats.map((f) => [
      f.name,
      FIT_STATUS_LABEL[f.status],
      rs(f.fixedMonthly),
      rs(f.setupInvestment),
      rs(f.contributionPerOrder),
      be(f.breakEven),
      f.capacityPerDay ? `${Math.round(f.capacityPerDay)}` : "-",
      f.paybackMonths === null ? "Never" : `${f.paybackMonths.toFixed(1)} mo`,
    ]),
    { colors: r.formats.map((f) => [undefined, f.status === "suitable" ? GOOD : f.status === "validate" ? WARN : BAD]) },
  );
  for (const f of r.formats) {
    sub(f.name);
    bullets([...f.reasons, ...f.constraints]);
  }

  // ---- 3. Location comparison ---------------------------------------------
  heading("Location comparison (SiteDNA)");
  table(
    [{ h: "Criterion", w: 28 }, ...r.sites.map((s) => ({ h: s.name, w: 24 }))],
    [
      ...CRITERION_ORDER.map((k) => [
        CRITERIA[k].short,
        ...r.sites.map((s) => {
          const c = s.criteria.find((x) => x.id === k)!;
          return !c.applicable ? "Not scored" : c.score === null ? "Missing" : `${c.score} (${c.evidence === "verified" ? "verified" : "estimated"}) w${Math.round(c.weight)}%`;
        }),
      ]),
      ["Weighted score", ...r.sites.map((s) => (s.blocked ? "BLOCKED" : s.score === null ? "Incomplete" : `${s.score}/100 ${BAND_LABEL[s.band!]}${s.state === "provisional" ? " (provisional)" : ""}`))],
      ["Evidence", ...r.sites.map((s) => `${s.completeness}% (verified ${s.verifiedPct}%)`)],
    ],
  );
  for (const s of r.sites) {
    sub(s.name);
    para(s.recommendation, { lh: 4.3 });
    y += 1;
    if (s.advantages.length) bullets(s.advantages.map((x) => `Advantage - ${x}`));
    if (s.disadvantages.length) bullets(s.disadvantages.map((x) => `Disadvantage - ${x}`));
    if (s.financialRisks.length) bullets(s.financialRisks.map((x) => `Financial risk - ${x}`));
    if (s.restrictions.length) bullets(s.restrictions.map((x) => `Restriction - ${x}`));
    if (s.missing.length) bullets(s.missing.map((x) => `Missing - ${x}`), WARN);
  }
  sub("Daypart counts (target customers per hour)");
  table(
    [{ h: "Site", w: 30 }, ...DAYPART_ORDER.map((d) => ({ h: DAYPARTS[d], w: 12, align: "right" as const })), { h: "Source", w: 16 }],
    r.dayparts.map((d) => [d.name, ...DAYPART_ORDER.map((x) => (d.values[x] === null ? "-" : String(d.values[x]))), d.source === "example" ? "Example data" : d.source === "comparable" ? "Comparable sales" : "Field observation"]),
  );

  // ---- 4. Financial feasibility -------------------------------------------
  heading("Financial feasibility (ProfitGate)");
  const fin = r.finance;
  if (!fin.ok) para(`The financial model is incomplete. Missing: ${fin.missing.join(", ")}.`, { color: WARN });
  else {
    table(
      [
        { h: "Measure", w: 40 },
        { h: "Value", w: 30, align: "right" },
        { h: "How it is calculated", w: 60 },
      ],
      [
        ["Contribution per order", rs(fin.contributionPerOrder), `Net order value ${rs(fin.netPerOrder)} - variable costs ${rs(fin.variablePerOrder)}`],
        ["Monthly fixed costs", rs(fin.fixedMonthly), "Rent, maintenance, salaries, utilities and overheads"],
        ["Operating break-even", be(fin.breakEven), `Fixed costs / (contribution x ${a.finance.daysPerMonth} days)`],
        ["Expected orders", `${Math.round(a.finance.ordersPerDay)} / day`, "Your assumption"],
        ["Monthly net sales", rs(fin.monthlySales), "Excluding GST"],
        ["Monthly operating result", rs(fin.operatingResult), "Contribution - fixed costs, before tax, interest and depreciation"],
        ["Cash needed to open", rs(fin.investment.totalCash), `Setup ${rs(fin.investment.setupSpend)} + deposit ${rs(fin.investment.deposit)} (recoverable) + reserve ${rs(fin.investment.workingCapital)}`],
        ["Payback of setup spend", fin.paybackWithRampMonths === null ? "Over 5 years" : `${fin.paybackWithRampMonths} months`, `Including a ${a.finance.rampMonths}-month ramp-up`],
      ],
    );
    // Break-even chart.
    const pts = breakEvenSeries(a.finance, fin);
    const ch = 52;
    ensure(ch + 12);
    sub("Revenue vs cost");
    const x0 = M + 18;
    const cw = CW - 22;
    const yTop = y;
    const maxY = Math.max(...pts.map((p) => Math.max(p.sales, p.cost)), 1);
    const maxX = pts[pts.length - 1]?.orders || 1;
    const px = (o: number) => x0 + (o / maxX) * cw;
    const py = (v: number) => yTop + ch - (v / maxY) * ch;
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.2);
    for (let i = 0; i <= 4; i++) {
      const v = (maxY / 4) * i;
      doc.line(x0, py(v), x0 + cw, py(v));
      font(6.5, false, MUTED);
      doc.text(pdfText(rs(v).replace("Rs ", "")), x0 - 2, py(v) + 1, { align: "right" });
    }
    const line = (key: "sales" | "cost", color: string) => {
      doc.setDrawColor(color);
      doc.setLineWidth(0.6);
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1]!;
        const p1 = pts[i]!;
        doc.line(px(p0.orders), py(p0[key]), px(p1.orders), py(p1[key]));
      }
    };
    line("sales", BLUE);
    line("cost", ORANGE);
    if (fin.breakEven.kind === "orders" && fin.breakEven.perDay <= maxX) {
      doc.setDrawColor(INK);
      doc.setLineDashPattern([1.2, 1.2], 0);
      doc.line(px(fin.breakEven.perDay), yTop, px(fin.breakEven.perDay), yTop + ch);
      doc.setLineDashPattern([], 0);
      font(7, true, INK);
      doc.text(`Break-even ${Math.ceil(fin.breakEven.perDay)}/day`, px(fin.breakEven.perDay) + 1.5, yTop + 3);
    }
    font(7, false, MUTED);
    doc.text("Orders per day", x0 + cw / 2, yTop + ch + 6, { align: "center" });
    doc.text("0", x0, yTop + ch + 3.5);
    doc.text(String(Math.round(maxX)), x0 + cw, yTop + ch + 3.5, { align: "right" });
    font(7.5, false, BLUE);
    doc.text("Net sales / month", x0 + 2, yTop + ch + 10);
    font(7.5, false, ORANGE);
    doc.text("Total cost / month", x0 + 32, yTop + ch + 10);
    y = yTop + ch + 15;

    sub("Channel margins");
    table(
      [
        { h: "Channel", w: 24 },
        { h: "Share", w: 10, align: "right" },
        { h: "Net value", w: 14, align: "right" },
        { h: "Variable costs", w: 16, align: "right" },
        { h: "Contribution", w: 16, align: "right" },
        { h: "Margin", w: 10, align: "right" },
      ],
      fin.channels.map((c) => [
        ({ dine_in: "Dine-in", takeaway: "Takeaway", direct_delivery: "Direct delivery", aggregator: "Aggregators" } as const)[c.channel],
        `${Math.round(c.share * 100)}%`,
        rs(c.net),
        rs(c.variable),
        rs(c.contribution),
        `${c.marginPct.toFixed(0)}%`,
      ]),
    );
    sub("Scenarios (your what-if cases, not predictions)");
    const keys: ScenarioKey[] = ["conservative", "base", "optimistic"];
    table(
      [{ h: "Measure", w: 30 }, ...keys.map((k) => ({ h: SCENARIO_LABEL[k], w: 20, align: "right" as const }))],
      [
        ["Orders per day", ...keys.map((k) => `${Math.round(k === "base" ? a.finance.ordersPerDay : a.finance.scenarios[k].ordersPerDay)}`)],
        ["Contribution / order", ...keys.map((k) => rs(r.scenarios[k].contributionPerOrder))],
        ["Monthly result", ...keys.map((k) => rs(r.scenarios[k].operatingResult))],
        ["Break-even", ...keys.map((k) => be(r.scenarios[k].breakEven))],
        ["Payback incl. ramp-up", ...keys.map((k) => (r.scenarios[k].paybackWithRampMonths === null ? "Over 5 years" : `${r.scenarios[k].paybackWithRampMonths} mo`))],
      ],
    );
    sub("Sensitivity of the monthly result (each driver +/-20%)");
    table(
      [
        { h: "Driver", w: 30 },
        { h: "20% worse", w: 20, align: "right" },
        { h: "20% better", w: 20, align: "right" },
      ],
      r.sensitivity.tornado.map((t) => [t.label, rs(t.low), rs(t.high)]),
    );
    para(`Rent +20%: monthly result ${rs(r.sensitivity.rent[2]?.result ?? NaN)}. Orders -20%: ${rs(r.sensitivity.orders[1]?.result ?? NaN)}.`, { size: 8.5, color: MUTED });
  }
  for (const w of fin.warnings) para(`Note: ${w}`, { size: 8, color: MUTED });

  // ---- 5. No-Go ------------------------------------------------------------
  heading("No-Go Engine");
  para(`${VERDICT_LABEL[r.nogo.verdict]} - ${r.nogo.headline}`, { bold: true, color: vColor, lh: 4.4 });
  y += 1;
  for (const g of r.nogo.gates) {
    sub(g.name);
    table(
      [
        { h: "Check", w: 34 },
        { h: "Result", w: 14 },
        { h: "Detail", w: 62 },
      ],
      g.checks.map((c) => [c.label, c.state === "pass" ? "Pass" : c.state === "warn" ? "Caution" : c.state === "missing" ? (c.optional ? "Optional" : "Missing") : c.critical ? "CRITICAL" : "Failed", c.detail]),
      { colors: g.checks.map((c) => [undefined, c.state === "pass" ? GOOD : c.state === "fail" ? BAD : WARN]) },
    );
  }

  // ---- 6. Demand validation -------------------------------------------------
  heading("Demand validation plan (DemandProof)");
  if (!a.experiments.length) para("No experiments planned yet. Plan at least one test that takes real money - a permitted pop-up, pre-orders or a menu trial.");
  else
    table(
      [
        { h: "Experiment", w: 26 },
        { h: "Hypothesis", w: 50 },
        { h: "Budget", w: 14, align: "right" },
        { h: "Status / result", w: 30 },
      ],
      a.experiments.map((e) => {
        const res = r.demand.results.find((x) => x.id === e.id)!;
        return [
          EXPERIMENTS[e.type].name,
          e.hypothesis || e.metric,
          rs(e.budget),
          res.hasResults ? `${res.purchases} paid purchases, ${res.interest + res.enquiries} interest signals${res.targetMet === null ? "" : res.targetMet ? " - target met" : " - target missed"}` : e.status === "planned" ? "Planned" : "Running",
        ];
      }),
    );
  para("Interest signals (views, clicks, survey answers) are not counted as demand; only paid purchases are.", { size: 8, color: MUTED });

  // ---- 7. Traction ---------------------------------------------------------
  heading("30-day traction strategy (TractionLoop)");
  const t = r.traction;
  para(
    `Launch budget ${rs(t.budget)}. Contribution per order ${rs(t.contributionPerOrder)}; with ${t.ordersPerCustomer || "-"} orders per new customer in 90 days, the affordable cost per customer is ${t.affordableCac === null ? "-" : rs(t.affordableCac)} and the target is ${t.targetCac === null ? "-" : rs(t.targetCac)}${t.customerGoal ? `, for a goal of ${t.customerGoal} new customers` : ""}.`,
    { lh: 4.4 },
  );
  y += 1;
  for (const w of t.weeks) {
    sub(`${w.title} - ${rs(w.budget)}`);
    bullets(w.tactics.map((x) => `${x.name}${x.paid ? ` (${rs(x.budget)})` : " (no cost)"}: ${x.how} Measure: ${x.measure}`));
  }

  // ---- 8. Next steps -------------------------------------------------------
  heading("Final next steps");
  const tag = { critical: "CRITICAL", high: "HIGH", evidence: "EVIDENCE", plan: "PLAN" } as const;
  const tagColor = { critical: BAD, high: BAD, evidence: WARN, plan: BLUE } as const;
  r.nextSteps.forEach((s, i) => {
    font(8.5, false, INK);
    const lines = doc.splitTextToSize(pdfText(s.text), CW - 30) as string[];
    ensure(lines.length * 4.2 + 1);
    doc.setDrawColor(MUTED);
    doc.setLineWidth(0.3);
    doc.rect(M, y - 3, 3, 3);
    font(7, true, tagColor[s.priority]);
    doc.text(`${i + 1}. ${tag[s.priority]}`, M + 5, y - 0.4);
    font(8.5, false, INK);
    lines.forEach((l, li) => doc.text(l, M + 27, y - 0.4 + li * 4.2));
    y += lines.length * 4.2 + 1.5;
  });

  y += 4;
  para(DISCLAIMER, { size: 8, color: MUTED, lh: 3.8 });
  y += 2;
  para("Want help validating this decision? LARA Solutions offers QSR feasibility studies, local demand validation and growth strategy - www.larasolutions.co.in - info@larasolutions.co.in", { size: 8.5, color: BLUE, lh: 4 });

  // ---- Footers -------------------------------------------------------------
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.2);
    doc.line(M, H - 11, W - M, H - 11);
    font(7, false, MUTED);
    doc.text("LARA QSR Compass - decision support, not a guarantee or investment advice", M, H - 7);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 7, { align: "right" });
  }
  return doc;
}

export const qsrReportFileName = (a: Analysis) => {
  const slug = (a.profile.businessName || "qsr").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "qsr";
  return `${slug}-qsr-decision-report-${new Date().toISOString().slice(0, 10)}.pdf`;
};
