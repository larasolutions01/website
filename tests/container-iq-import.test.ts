import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { readCsv, readDocx, readXlsx } from "@/lib/container-iq/import/readers";
import { classifyHeader, draftFromTables, draftFromText, parseDims, parseNum, toCargoItems } from "@/lib/container-iq/import/extract";
import { pdfToTable, type TextItem } from "@/lib/container-iq/import/pdf-layout";
import { fromAiItems } from "@/lib/container-iq/import/ai";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const col = (i: number) => String.fromCharCode(65 + i);

/** Minimal .xlsx: strings via the shared-strings table (and inline strings), numbers as numbers. */
function makeXlsx(sheetName: string, rows: (string | number)[][]) {
  const shared: string[] = [];
  const sheetRows = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          if (v === "") return "";
          const ref = `${col(ci)}${ri + 1}`;
          if (typeof v === "number") return `<c r="${ref}"><v>${v}</v></c>`;
          if (ci % 2) return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
          shared.push(v);
          return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
        })
        .join("");
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join("");
  return zipSync({
    "xl/workbook.xml": strToU8(`<workbook xmlns:r="r"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/sharedStrings.xml": strToU8(`<sst>${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`),
  });
}

/** Minimal .docx with a paragraph and one table. */
function makeDocx(intro: string, rows: string[][]) {
  const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  const tbl = `<w:tbl><w:tblPr/>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr/>${p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
  return zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${p(intro)}${tbl}${p("Thank you.")}</w:body></w:document>`) });
}

describe("number and dimension parsing", () => {
  it("reads numbers in common formats", () => {
    expect(parseNum("1,200.5")).toBe(1200.5);
    expect(parseNum("1.200,5")).toBe(1200.5);
    expect(parseNum("12,5")).toBe(12.5);
    expect(parseNum("1 200 kg")).toBe(1200);
    expect(parseNum("18 kg")).toBe(18);
    expect(parseNum("")).toBeNull();
  });
  it("reads combined dimensions with units", () => {
    expect(parseDims("60 x 40 x 30 cm")).toEqual({ l: 60, w: 40, h: 30, unit: "cm" });
    expect(parseDims("1.2×0.8×1.0m")).toEqual({ l: 1.2, w: 0.8, h: 1, unit: "m" });
    expect(parseDims('48"x40"x36"')).toEqual({ l: 48, w: 40, h: 36, unit: "in" });
    expect(parseDims("1200*1000*1400")).toEqual({ l: 1200, w: 1000, h: 1400, unit: null });
    expect(parseDims("no sizes here")).toBeNull();
  });
  it("recognises packing-list headers", () => {
    expect(classifyHeader("Description of Goods")).toBe("name");
    expect(classifyHeader("Carton Dimension (cm)")).toBe("dims");
    expect(classifyHeader("Gross Wt/Ctn (kg)")).toBe("weight");
    expect(classifyHeader("Total G.W. (kg)")).toBe("totalWeight");
    expect(classifyHeader("Net Wt")).toBe("netWeight");
    expect(classifyHeader("Qty (Ctns)")).toBe("qty");
    expect(classifyHeader("Marks & Nos")).toBe("name");
    expect(classifyHeader("H (cm)")).toBe("height");
    expect(classifyHeader("CBM")).toBe("cbm");
  });
});

describe("reading packing lists", () => {
  it("Excel: finds the header under title rows, uses the per-carton weight, skips the totals row", () => {
    const xlsx = makeXlsx("Packing List", [
      ["PACKING LIST"],
      ["Invoice No: INV-2026-114", "", "Date: 14 Nov 2026"],
      ["Sr No", "Description of Goods", "Qty (Ctns)", "Carton Dimension (cm)", "Gross Wt/Ctn (kg)", "Total G.W. (kg)", "CBM"],
      [1, "Ceramic Tiles", 120, "60 x 40 x 30", 22.5, 2700, 8.64],
      [2, "Tile Adhesive", 40, "40x30x25", 25, 1000, 1.2],
      ["", "TOTAL", 160, "", "", 3700, 9.84],
    ]);
    const read = readXlsx(xlsx);
    expect(read.tables[0]!.name).toBe('Sheet "Packing List"');
    const draft = draftFromTables(read.tables, read.text)!;
    expect(draft.rows).toHaveLength(2);
    expect(draft.dimUnit).toBe("cm");
    expect(draft.dimUnitAssumed).toBe(false);
    expect(draft.weightIsTotal).toBe(false);
    const { items } = toCargoItems(draft);
    expect(items.map((i) => [i.name, i.length, i.width, i.height, i.weight, i.quantity, i.category])).toEqual([
      // The document's line numbers stay in front, so lines are easy to match back.
      ["1 Ceramic Tiles", 60, 40, 30, 22.5, 120, "carton"],
      ["2 Tile Adhesive", 40, 30, 25, 25, 40, "carton"],
    ]);
  });

  it("Excel: reads a two-row header (Dimensions (mm) over L / W / H) and converts mm to cm", () => {
    const xlsx = makeXlsx("PL", [
      ["Item", "Pallets", "Dimensions (mm)", "", "", "Weight per pallet (kg)"],
      ["", "", "L", "W", "H", ""],
      ["Machine parts", 10, 1200, 1000, 1400, 480],
    ]);
    const read = readXlsx(xlsx);
    const { items } = toCargoItems(draftFromTables(read.tables)!);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: "Machine parts", length: 120, width: 100, height: 140, weight: 480, quantity: 10 });
  });

  it("Word: reads a table with inches and pounds", () => {
    const docx = makeDocx("Packing list for PO 4471", [
      ["Item", "L x W x H", "Weight (lbs)", "Quantity", "Package type"],
      ["Spare parts crate", "48 x 40 x 36 in", "300", "5", "Wooden crate"],
    ]);
    const read = readDocx(docx);
    expect(read.tables).toHaveLength(1);
    expect(read.text).toContain("Packing list for PO 4471");
    const draft = draftFromTables(read.tables, read.text)!;
    expect(draft.weightUnit).toBe("lb");
    const { items } = toCargoItems(draft);
    expect(items[0]).toMatchObject({ name: "Spare parts crate", length: 121.9, width: 101.6, height: 91.4, weight: 136.08, quantity: 5, category: "crate" });
  });

  it("CSV: infers millimetres from the numbers when no unit is given (and flags it)", () => {
    const read = readCsv("Description;Length;Width;Height;Weight;Qty\nBox A;600;400;400;18;100\nBox B;500;300;300;9,5;40\n");
    const draft = draftFromTables(read.tables)!;
    expect(draft.dimUnit).toBe("mm");
    expect(draft.dimUnitAssumed).toBe(true);
    const { items } = toCargoItems(draft);
    expect(items.map((i) => [i.length, i.width, i.height, i.weight])).toEqual([
      [60, 40, 40, 18],
      [50, 30, 30, 9.5],
    ]);
    // The visitor can change the unit in the review step
    expect(toCargoItems(draft, { ...draft, dimUnit: "cm" }).items[0]!.length).toBe(600);
  });

  it("divides a total-weight column by the quantity", () => {
    const read = readCsv("Product,Qty,Size (cm),Total weight (kg)\nChairs,20,50 x 50 x 90,240\n");
    const draft = draftFromTables(read.tables)!;
    expect(draft.weightIsTotal).toBe(true);
    expect(toCargoItems(draft).items[0]!.weight).toBe(12);
  });

  it("reads loose text lines when there's no table", () => {
    const draft = draftFromText("Shipment notes\nExcavator CAT 320 – 420 x 275 x 255 cm, 9,500 kg, 1 unit\n2 pallets of spares 120x100x140 cm 480 kg each\n")!;
    const { items } = toCargoItems(draft);
    expect(items[0]).toMatchObject({ name: "Excavator CAT 320", length: 420, width: 275, height: 255, weight: 9500, quantity: 1 });
    expect(items[1]).toMatchObject({ length: 120, width: 100, height: 140, weight: 480, quantity: 2, category: "pallet" });
  });

  it("PDF: rebuilds rows from text positions and aligns them under the header", () => {
    const t = (str: string, x: number, y: number, w: number): TextItem => ({ str, x, y, w, h: 10, page: 1 });
    const items = [
      t("PACKING LIST", 50, 760, 90),
      t("Description", 50, 700, 60),
      t("Qty", 200, 700, 20),
      t("Dimensions (cm)", 260, 700, 80),
      t("Weight (kg)", 380, 700, 60),
      t("Steel", 50, 680, 25),
      t("pipes", 78, 680, 28),
      t("12", 205, 680, 10),
      t("600 x 30 x 30", 262, 680, 70),
      t("850", 390, 680, 20),
      t("Total", 50, 660, 25),
      t("12", 205, 660, 10),
    ];
    const { table } = pdfToTable(items);
    const draft = draftFromTables([table])!;
    const { items: cargo } = toCargoItems(draft);
    expect(cargo).toHaveLength(1);
    expect(cargo[0]).toMatchObject({ name: "Steel pipes", length: 600, width: 30, height: 30, weight: 850, quantity: 12 });
  });

  it("returns nothing for documents without cargo dimensions", () => {
    expect(draftFromTables(readCsv("Name,Phone\nRavi,123\n").tables)).toBeNull();
    expect(draftFromText("Dear customer, thank you for your order.")).toBeNull();
  });

  it("keeps the planner's limits and combines identical lines", () => {
    const lines = ["Item,Dims (cm),Weight (kg),Qty", ...Array.from({ length: 105 }, (_, i) => `Box ${i},${40 + i} x 30 x 30,10,2`), "Box 0,40 x 30 x 30,10,3"];
    const { items, warnings } = toCargoItems(draftFromTables(readCsv(lines.join("\n")).tables)!);
    expect(items).toHaveLength(100);
    expect(items[0]!.quantity).toBe(5); // Box 0 appears twice: 2 + 3
    expect(warnings.some((w) => w.includes("combined"))).toBe(true);
    expect(warnings.some((w) => w.includes("first 100"))).toBe(true);
  });
});

describe("package sizes in every layout", () => {
  // Like an Indian project packing list: a merged "Each Package Size in Meters L x W x H" heading over three
  // unlabelled columns, per-box and line-total weights (net and gross), serial numbers, section totals.
  const projectList = [
    ["", "", "ANNEXURE-1 (DETAILED PACKING LIST)", "", "", "", "", "", "", "", "", "WO.: 6277/01"],
    ["Sr.\nNo.", "Description/Details of Content", "No. of \nPackage", "Box / Case Nos.", "Package\nType", "Each Package Size \nin Meters.\nL xWxH (OUT SIDE)", "", "", "Total\nCBM", "Total\n Net Wt./Per Box (kg.)", "Total \nGross Wt./Per Box (kg.)", "Total Net\n (kg.)", "Total \nGross Wt.\n(kg.)"],
    ["1", "ACCESSORIES", "1", "1", "WOODEN BOX", "1.375", "1.300", "0.600", "1.07", "165.000", "260.000", "165.000", "260.000"],
    ["2", "HV BUSHING (245/800)", "1", "2", "WOODEN BOX", "5.450", "0.610", "0.685", "2.28", "325.000", "450.000", "325.000", "450.000"],
    ["3", "HV BUSHING (245/800)", "1", "3", "WOODEN BOX", "5.450", "0.610", "0.685", "2.28", "325.000", "450.000", "325.000", "450.000"],
    ["", " TOTAL  :(A)", "3", "", "", "", "", "", "5.63", "", "", "815.000", "1160.000"],
    [],
    ["1", "TRANSFORMER OIL - 4 Drums", "1", "4", "WOODEN PALLET", "1.222", "1.222", "1.430", "2.14", "720.000", "800.000", "720.000", "800.000"],
    ["1", "MAIN UNIT (OIL FILLED)", "1", "5", "UNPACKED", "6.500", "3.000", "4.000", "78.00", "70000.000", "70500.000", "70000.000", "70500.000"],
    ["", "GROSS TOTAL: ( A + B )", "5", "", "", "", "", "", "85.77", "", "", "71535.000", "72460.000"],
  ];

  it("reads a size heading spread over three unlabelled columns, in metres, with per-box gross weights", () => {
    const draft = draftFromTables([{ name: "S_6277_01", rows: projectList }])!;
    expect(draft.dimUnit).toBe("m");
    expect(draft.dimUnitAssumed).toBe(false);
    const { items } = toCargoItems(draft);
    expect(items.map((i) => [i.name, i.length, i.width, i.height, i.weight, i.quantity])).toEqual([
      ["1 ACCESSORIES", 137.5, 130, 60, 260, 1],
      // Boxes 2 and 3 are the same package: combined, without their separate serial numbers.
      ["HV BUSHING (245/800)", 545, 61, 68.5, 450, 2],
      ["1 TRANSFORMER OIL - 4 Drums", 122.2, 122.2, 143, 800, 1],
      ["1 MAIN UNIT (OIL FILLED)", 650, 300, 400, 70500, 1],
    ]);
    // Gross per box, not net: the weights add up to the document's gross total.
    expect(items.reduce((s, i) => s + i.weight * i.quantity, 0)).toBe(72460);
    expect(items[2]!.category).toBe("pallet");
  });

  it("reads three plain numbers in one size cell (a merged size heading read from a PDF)", () => {
    const { items } = toCargoItems(draftFromTables(readCsv("Description,Package size in meters L x W x H,Gross Wt./Per Box (kg),No. of packages\nRadiator,3.200 1.650 1.450,2030,3\n").tables)!);
    expect(items[0]).toMatchObject({ length: 320, width: 165, height: 145, weight: 2030, quantity: 3 });
  });

  // Like a refinery spares packing list: the quantity counts items (NOS / EA / PC); each line with a package
  // type and size is one package holding them, and the lines without a package are its contents.
  const sparesList = [
    ["PACKING LIST"],
    ["Sr. No.", "Item Description", "HSN CODE", "Qty. (NOS)", "UOM", "Type of Package", "NET Wt.in KGs", "GROSS Wt.in KGs", "Dimesions (L x W x H) in CM"],
    ["1", "Hardware set of underdrain collector", "73079300", "3", "EA", "Wooden Box", "65", "84", "65 X 50 X 40 CM"],
    ["2", "Hardware set of middle collector", "73079300", "3", "EA", "", "", "", ""],
    ["3", "Sight Glass; Type flat; Acrylic", "73079300", "2", "PC", "", "", "", ""],
    ["5", "CSRL Pipe Spools with fittings", "73079300", "21", "PC", "Wooden Pallet", "2,600", "3,010", "615 X  170.2 X 83.9"],
    ["6", "CSRL Pipe Spools with fittings", "73079300", "14", "PC", "", "", "", ""],
    ["7", "Hardware Qty. 1 Lot", "73079300", "1", "EA", "Wooden Box", "190", "235", "83.9 X 83.9 X 86.4"],
    ["", "", "", "", "", "", "2,855", "3,329", ""],
  ];

  it("reads an item count packed in one package as one package of the line's weight", () => {
    const { items, warnings } = toCargoItems(draftFromTables([{ name: "Internals", rows: sparesList }])!);
    expect(items.map((i) => [i.name, i.length, i.width, i.height, i.weight, i.quantity, i.category])).toEqual([
      ["1 Hardware set of underdrain collector", 65, 50, 40, 84, 1, "crate"],
      ["5 CSRL Pipe Spools with fittings", 615, 170.2, 83.9, 3010, 1, "pallet"],
      ["7 Hardware Qty. 1 Lot", 83.9, 83.9, 86.4, 235, 1, "crate"],
    ]);
    expect(items.reduce((s, i) => s + i.weight * i.quantity, 0)).toBe(3329);
    expect(warnings.join(" ")).toMatch(/read as one package of the line's weight: Hardware set of underdrain collector \(3 items\), CSRL Pipe Spools with fittings \(21 items\)/);
  });

  it("keeps a real package count as packages", () => {
    // Cartons counted in pieces, no content lines: 100 cartons, weight per carton from the line total.
    const pcs = toCargoItems(draftFromTables(readCsv("Description,Qty (PCS),Package Type,Carton size (cm),Total Gross Wt (kg)\nT-shirts,100,Carton,60 x 40 x 40,1800\n").tables)!).items;
    expect(pcs[0]).toMatchObject({ quantity: 100, weight: 18 });
    // An item count that would make one package impossibly dense (1,800 kg in 0.096 m³) stays a package count.
    const dense = toCargoItems(draftFromTables(readCsv("Description,Qty (NOS),Package Type,Carton size (cm),Total Gross Wt (kg)\nBolts,100,Carton,60 x 40 x 40,1800\n").tables)!).items;
    expect(dense[0]).toMatchObject({ quantity: 100, weight: 18 });
    // "No. of packages" is always a package count.
    const pk = toCargoItems(draftFromTables(readCsv("Description,No. of packages,UOM,Package Type,Size (cm),Total Gross Wt (kg)\nCrates,4,EA,Crate,120 x 100 x 90,1600\n").tables)!).items;
    expect(pk[0]).toMatchObject({ quantity: 4, weight: 400 });
  });

  it("never reads product sizes or grain ranges as package sizes", () => {
    // Like PKG.pdf: product grades and grain sizes in the description, no package sizes; the totals row shows the weights are per line.
    const d = draftFromTables(readCsv('Description of Goods,No. of Pkgs,Gross Weight (kg)\n"Durocel 222, 1/8"" (3mm) Range(mm) 2-4mm",2,2100\n"Durocel 222, 1/2"" (13mm) Range(mm) 11-15mm",4,4200\nTotal,6,6300\n').tables);
    const { items } = toCargoItems(d!);
    expect([items[0]!.length, items[0]!.width, items[0]!.height].every((v) => Number.isNaN(v))).toBe(true);
    expect(items[0]).toMatchObject({ quantity: 2, weight: 1050 });
  });
});

describe("AI reader results", () => {
  it("converts AI-extracted lines (with their own units) into cargo rows", () => {
    const draft = fromAiItems([
      { name: "Generator", length: 3.2, width: 1.4, height: 1.9, dimensionUnit: "m", weight: 2.5, weightUnit: "t", weightIsTotalForLine: false, quantity: 2, packageType: "crate" },
      { name: "Cartons", length: 600, width: 400, height: 300, dimensionUnit: "mm", weight: 400, weightUnit: "kg", weightIsTotalForLine: true, quantity: 20, packageType: "carton" },
    ]);
    const { items } = toCargoItems(draft);
    expect(items[0]).toMatchObject({ name: "Generator", length: 320, width: 140, height: 190, weight: 2500, quantity: 2, category: "crate" });
    expect(items[1]).toMatchObject({ length: 60, width: 40, height: 30, weight: 20, quantity: 20, category: "carton" });
  });
});

describe("AI reader endpoint", () => {
  it("returns validated lines, rejects non-PDF files and bots", async () => {
    const { vi } = await import("vitest");
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const answer = { items: [{ name: "Crates", length: 120, width: 80, height: 100, dimensionUnit: "cm", weight: 350, weightUnit: "kg", weightIsTotalForLine: false, quantity: 3, packageType: "crate" }, { name: "Bad", length: -1 }], notes: [] };
    const fetchMock = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { POST } = await import("@/app/api/container-iq/extract/route");
      const call = (body: unknown, ip: string) => POST(new Request("http://localhost/api/container-iq/extract", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }));
      const ok = await call({ text: "Three crates 120 x 80 x 100 cm, 350 kg each", website: "" }, "10.0.0.1");
      expect(ok.status).toBe(200);
      const json = (await ok.json()) as { items: unknown[] };
      expect(json.items).toHaveLength(1); // the invalid line is dropped
      expect((await call({ pdfBase64: "aGVsbG8=", website: "" }, "10.0.0.2")).status).toBe(400); // not a PDF
      expect((await call({ text: "x", website: "spam" }, "10.0.0.3")).status).toBe(400); // honeypot
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});

describe("packing lists without package sizes", () => {
  const t = (str: string, x: number, y: number, w: number): TextItem => ({ str, x, y, w, h: 8, page: 1 });
  /** A layout like many export packing lists: a 4-line header, items spread over several lines, a totals row, no sizes. */
  const items: TextItem[] = [
    t("PACKING LIST", 270, 800, 70),
    t("Consignee: Example Trading LLC", 33, 780, 140),
    t("Description of Goods", 46, 700, 80),
    t("GROSS", 549, 700, 26),
    t("No. & kind", 150, 690, 40),
    t("Marks & Nos.", 329, 690, 50),
    t("NET WEIGHT", 475, 690, 45),
    t("(HS 69099000)", 50, 680, 60),
    t("PACKAGING", 234, 680, 45),
    t("Quantity Mt.", 407, 680, 48),
    t("WEIGHT IN", 542, 680, 38),
    t("of Pkgs.", 156, 670, 32),
    t("Container No.", 330, 670, 52),
    t("IN KG.", 490, 670, 26),
    t("CERAMIC MEDIA", 37, 655, 70),
    t("KG.", 558, 655, 14),
    t("Media type A, 3mm", 37, 645, 80),
    t("2 Bags @ 1 Ton each", 205, 635, 80),
    t("Range 2-4mm", 48, 625, 55),
    t("2", 157, 625, 5),
    t("Bag", 178, 625, 15),
    t("2.000", 419, 625, 22),
    t("2000.00", 499, 625, 30),
    t("2100.00", 562, 625, 30),
    t("On 2 Pallets", 234, 615, 48),
    t("Lot No 1001", 47, 605, 50),
    t("Media type B, 6mm", 37, 595, 80),
    t("4 Bags @ 1 Ton each", 205, 585, 80),
    t("Range 4-8mm", 48, 575, 55),
    t("4", 157, 575, 5),
    t("Bag", 178, 575, 15),
    t("4.000", 419, 575, 22),
    t("4000.00", 499, 575, 30),
    t("4200.00", 562, 575, 30),
    t("On 4 Pallets", 234, 565, 48),
    t("Lot No 1002", 47, 555, 50),
    t("6 PALLETS (6 Bags @ 1 Ton each)", 118, 545, 120),
    t("Total", 118, 535, 22),
    t("6", 155, 535, 5),
    t("6.0000", 414, 535, 26),
    t("6000.00", 493, 535, 30),
    t("6300.00", 557, 535, 30),
  ];

  it("reads multi-line headers and items, uses the gross weight and the totals row to get the weight per pallet", () => {
    const { table, text } = pdfToTable(items);
    const draft = draftFromTables([table], text)!;
    expect(draft.rows.map((r) => [r.name, r.quantity, r.weight, r.category, r.length])).toEqual([
      ["Media type A, 3mm", 2, 2100, "pallet", null],
      ["Media type B, 6mm", 4, 4200, "pallet", null],
    ]);
    expect(draft.weightIsTotal).toBe(true); // 2,100 + 4,200 = the 6,300 total
    expect(draft.weightBasisAssumed).toBe(false);
    expect(draft.dimUnit).toBe("cm");
    expect(draft.notes.some((n) => n.includes("doesn't list package sizes"))).toBe(true);
    const { items: cargo } = toCargoItems(draft);
    expect(cargo.map((c) => [c.weight, c.quantity, Number.isNaN(c.length)])).toEqual([
      [1050, 2, true],
      [1050, 4, true],
    ]);
  });

  it("fills one package size into lines without sizes", () => {
    const { table, text } = pdfToTable(items);
    const draft = draftFromTables([table], text)!;
    const { items: cargo, warnings } = toCargoItems(draft, { ...draft, fillSize: { l: 110, w: 110, h: 130 } });
    expect(cargo.map((c) => [c.length, c.width, c.height])).toEqual([
      [110, 110, 130],
      [110, 110, 130],
    ]);
    expect(warnings.some((w) => w.includes("no size"))).toBe(false);
    expect(toCargoItems(draft).warnings.some((w) => w.includes("2 lines still have no size"))).toBe(true);
  });

  it("does not take a quantity in tonnes as the package count", () => {
    expect(classifyHeader("Quantity Mt.")).toBeNull();
    expect(classifyHeader("No. & kind of Pkgs.")).toBe("qty");
  });

  it("accepts AI lines without sizes", () => {
    const draft = fromAiItems([{ name: "Bags on pallets", length: null, width: null, height: null, dimensionUnit: "cm", weight: 1050, weightUnit: "kg", weightIsTotalForLine: false, quantity: 16, packageType: "pallet" }]);
    const { items: cargo } = toCargoItems(draft, { ...draft, fillSize: { l: 120, w: 100, h: 140 } });
    expect(cargo[0]).toMatchObject({ length: 120, width: 100, height: 140, weight: 1050, quantity: 16, category: "pallet" });
  });
});

describe("PDF packing lists with a grouped size heading (L × W × H under 'Dimensions')", () => {
  const t = (str: string, x: number, y: number, w: number): TextItem => ({ str, x, y, w, h: 8, page: 1 });
  // Commercial-invoice-style packing list: item no., description, HSN code and qty on the left;
  // "Dimensions / Weight (Each)" over L | W | H | Nt. Wt | Gr. Wt | CBM on the right; an unlabelled totals row.
  const items: TextItem[] = [
    t("PACKING LIST", 830, 900, 110),
    t("Marks & Nos/", 183, 800, 72), t("No. & Kind", 382, 800, 56), t("Item No.", 488, 800, 44), t("Description of Goods", 548, 800, 120), t("HSN Code", 1102, 800, 56), t("Qty", 1183, 800, 18), t("U/M", 1230, 800, 22), t("Dimensions / Weight (Each)", 1264, 800, 147),
    t("Container No.", 183, 790, 72), t("of Pkgs", 382, 790, 39), t("LXWxH in cm (net /Gr. Wt. In kg)", 1264, 790, 176),
    t("Total No. of", 403, 780, 60), t("Total Volume :", 1264, 780, 75), t("2.10 CBM", 1390, 780, 54),
    t("Packages", 407, 770, 51), t("Total Weight (Kg)", 1272, 770, 92), t("1240", 1461, 770, 26),
    t("7", 426, 760, 13), t("L", 1289, 760, 7), t("W", 1343, 760, 12), t("H", 1390, 760, 9), t("Nt. Wt", 1417, 760, 35), t("Gr. Wt", 1476, 760, 36), t("CBM", 1533, 760, 27),
    t("Project spares", 183, 745, 80),
    t("1", 430, 735, 6), t("10.1", 508, 735, 17), t("N. 3 Gasket OD 1570 X ID 1463 X 87 THK", 548, 735, 260), t("391732900000", 1096, 735, 66), t("6", 1214, 735, 6), t("SET", 1234, 735, 23), t("87", 1286, 735, 15), t("66", 1342, 735, 15), t("59", 1387, 735, 15), t("180", 1433, 735, 23), t("200", 1491, 735, 23), t("0.34", 1550, 735, 23),
    t("n.1 Tie Rod set consists of:", 548, 725, 142),
    t("a) N-35 Tie Rod Assly MOC SD32750", 548, 715, 200),
    t("1", 430, 705, 6), t("10.2", 505, 705, 22), t("731819000000", 1096, 705, 66), t("50", 1207, 705, 13), t("Nos", 1235, 705, 21), t("163", 1283, 705, 22), t("89", 1342, 705, 15), t("74", 1387, 705, 15), t("150", 1433, 705, 23), t("170", 1491, 705, 23), t("1.07", 1550, 705, 23),
    t("b) N-60 Hardware SS316L", 548, 695, 160),
    t("5", 430, 685, 6), t("10.3", 505, 685, 22), t("Tube Sheet OD 1570 X 30 THK", 548, 685, 200), t("400942190000", 1096, 685, 66), t("5", 1214, 685, 6), t("Nos", 1235, 685, 21), t("110", 1283, 685, 22), t("90", 1342, 685, 15), t("40", 1387, 685, 15), t("820", 1433, 685, 23), t("870", 1491, 685, 23), t("0.40", 1550, 685, 23),
    t("Rope guide", 548, 675, 60), t("400942120000", 1096, 675, 66), t("1", 1214, 675, 6), t("Nos", 1235, 675, 21),
    t("7", 426, 660, 13), t("1150.00", 1423, 660, 43), t("1240.00", 1481, 660, 43), t("2.10", 1550, 660, 23),
  ];

  it("reads sizes from the L, W, H columns — never the HSN code — and weights per package from the line totals", () => {
    const { table, text } = pdfToTable(items);
    const draft = draftFromTables([table], text)!;
    const { items: cargo } = toCargoItems(draft);
    expect(cargo.map((c) => [c.name, c.length, c.width, c.height, c.weight, c.quantity])).toEqual([
      ["10.1 Gasket OD 1570 X ID 1463 X 87 THK", 87, 66, 59, 200, 1],
      ["10.2 Tie Rod set", 163, 89, 74, 170, 1],
      ["10.3 Tube Sheet OD 1570 X 30 THK", 110, 90, 40, 174, 5], // 870 kg for 5 boxes (the weights add up to the 1,240 kg total)
    ]);
    expect(draft.dimUnit).toBe("cm");
    expect(draft.weightIsTotal).toBe(true);
    expect(cargo.some((c) => c.length > 1000)).toBe(false);
  });
});
