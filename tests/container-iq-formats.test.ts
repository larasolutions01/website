import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import * as XLSX from "xlsx";
import { detectKind } from "@/lib/container-iq/import/sniff";
import { readHtml, readJson, readOdf, readPptx, readRtf, readCsv } from "@/lib/container-iq/import/readers";
import { readSpreadsheet, readDoc, docStructure } from "@/lib/container-iq/import/legacy";
import { parseEml } from "@/lib/container-iq/import/email";
import { readCargoFile } from "@/lib/container-iq/import/read-file";
import { bestDraft, draftFromKeyValues, draftFromTables, draftWithMapping, guessMapping, handlingFromText, inferMapping, parseDims, toCargoItems, type ImportDraft } from "@/lib/container-iq/import/extract";
import { fromAiItems } from "@/lib/container-iq/import/ai";

const ROWS = [
  ["Description", "L x W x H (cm)", "Gross weight (kg)", "Qty"],
  ["Crate A", "120 x 80 x 100", "350", "3"],
  ["Carton B", "60 x 40 x 40", "18", "50"],
];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const items = (d: ImportDraft | null) => toCargoItems(d!).items.map((i) => [i.name, i.length, i.width, i.height, i.weight, i.quantity]);
const EXPECTED = [
  ["Crate A", 120, 80, 100, 350, 3],
  ["Carton B", 60, 40, 40, 18, 50],
];
const u8 = (b: ArrayBuffer | Uint8Array | number[]) => (b instanceof Uint8Array ? b : new Uint8Array(b as ArrayBuffer));
const file = (bytes: Uint8Array | string, name: string) => new File([typeof bytes === "string" ? bytes : bytes.slice()], name);

/** A minimal Word 97 binary: FIB + piece table pointing at 8-bit text, in an OLE container. */
function makeDoc(text: string) {
  const word = new Uint8Array(4096);
  const dv = new DataView(word.buffer);
  dv.setUint16(0, 0xa5ec, true);
  dv.setUint16(0x0a, 0x0200, true); // table stream = 1Table
  dv.setUint16(32, 14, true); // csw
  dv.setUint16(62, 22, true); // cslw (34 + 14*2)
  dv.setUint16(152, 93, true); // cbRgFcLcb (64 + 22*4)
  const textAt = 2048;
  word.set(new TextEncoder().encode(text), textAt);
  const table = new Uint8Array(64);
  const tv = new DataView(table.buffer);
  table[0] = 0x02;
  tv.setUint32(1, 4 * 2 + 8, true); // lcb: 2 CPs + 1 PCD
  tv.setUint32(5, 0, true);
  tv.setUint32(9, text.length, true);
  tv.setUint32(13 + 2, (textAt * 2) | 0x40000000, true); // compressed (8-bit) piece
  dv.setUint32(154 + 66 * 4, 0, true); // fcClx
  dv.setUint32(154 + 67 * 4, 21, true); // lcbClx
  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, "/WordDocument", word);
  XLSX.CFB.utils.cfb_add(cfb, "/1Table", table);
  return u8(XLSX.CFB.write(cfb, { type: "array" }) as Uint8Array);
}

const utf16 = (s: string) => {
  const b = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) new DataView(b.buffer).setUint16(i * 2, s.charCodeAt(i), true);
  return b;
};

describe("file type detection (by content, not name)", () => {
  it("recognises formats even with a wrong or missing extension", () => {
    expect(detectKind(strToU8("%PDF-1.7\n..."), "scan.bin")).toBe("pdf");
    expect(detectKind(zipSync({ "word/document.xml": strToU8("<w:document/>") }), "file")).toBe("docx");
    expect(detectKind(zipSync({ "xl/workbook.xml": strToU8("<workbook/>") }), "x.dat")).toBe("xlsx");
    expect(detectKind(zipSync({ "ppt/presentation.xml": strToU8("<p/>") }), "deck")).toBe("pptx");
    expect(detectKind(zipSync({ mimetype: strToU8("application/vnd.oasis.opendocument.text"), "content.xml": strToU8("<x/>") }), "a.odt")).toBe("odf");
    expect(detectKind(zipSync({ "list.csv": strToU8("a,b") }), "files.zip")).toBe("zip");
    expect(detectKind(makeDoc("hi\r"), "old.doc")).toBe("doc");
    expect(detectKind(strToU8("{\\rtf1\\ansi hello}"), "x.txt")).toBe("rtf");
    expect(detectKind(strToU8("<html><body><table></table></body></html>"), "export.xls")).toBe("html");
    expect(detectKind(strToU8("From: a@example.com\nSubject: PL\nContent-Type: text/plain\n\nhello"), "mail")).toBe("eml");
    expect(detectKind(strToU8('[{"a":1}]'), "data.json")).toBe("json");
    expect(detectKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), "photo")).toBe("image");
    expect(detectKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10]), "x.png")).toBe("image");
    expect(detectKind(strToU8("Item;Qty\nBox;3\n"), "list.txt")).toBe("text");
    expect(detectKind(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0]), "blob.bin")).toBe("unsupported");
  });
});

describe("reading every format", () => {
  it("old Excel (.xls) and OpenDocument spreadsheets", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ROWS), "Packing");
    const xls = u8(XLSX.write(wb, { bookType: "xls", type: "array" }) as ArrayBuffer);
    expect(detectKind(xls, "list.xls")).toBe("sheet");
    const r = readSpreadsheet(xls);
    expect(items(draftFromTables(r.tables, r.text))).toEqual(EXPECTED);
    const ods = u8(XLSX.write(wb, { bookType: "ods", type: "array" }) as ArrayBuffer);
    expect(detectKind(ods, "list.ods")).toBe("odf");
    const o = readOdf(ods);
    expect(items(draftFromTables(o.tables, o.text))).toEqual(EXPECTED);
  });

  it("old Word (.doc): text and tables from the piece table", () => {
    const text = "Packing list\rDescription\x07L x W x H (cm)\x07Gross weight (kg)\x07Qty\x07\x07Crate A\x07120 x 80 x 100\x07350\x073\x07\x07Carton B\x0760 x 40 x 40\x0718\x0750\x07\x07Thank you\r";
    const r = readDoc(makeDoc(text));
    expect(r.text).toContain("Packing list");
    expect(r.tables[0]!.rows).toEqual(ROWS);
    expect(items(draftFromTables(r.tables, r.text))).toEqual(EXPECTED);
    expect(docStructure("A\x07B\x07\x07C\x07D\x07\x07After\r").tables[0]!.rows).toEqual([["A", "B"], ["C", "D"]]);
  });

  it("OpenDocument text (.odt), PowerPoint (.pptx), RTF, HTML and JSON", () => {
    const odt = zipSync({
      mimetype: strToU8("application/vnd.oasis.opendocument.text"),
      "content.xml": strToU8(`<office:document-content><office:body><office:text><text:p>Packing list</text:p><table:table>${ROWS.map((r) => `<table:table-row>${r.map((c) => `<table:table-cell><text:p>${esc(c)}</text:p></table:table-cell>`).join("")}</table:table-row>`).join("")}</table:table></office:text></office:body></office:document-content>`),
    });
    expect(items(draftFromTables(readOdf(odt).tables))).toEqual(EXPECTED);

    const pptx = zipSync({
      "ppt/presentation.xml": strToU8("<p/>"),
      "ppt/slides/slide1.xml": strToU8(`<p:sld><a:tbl>${ROWS.map((r) => `<a:tr>${r.map((c) => `<a:tc><a:txBody><a:p><a:r><a:t>${esc(c)}</a:t></a:r></a:p></a:txBody></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></p:sld>`),
    });
    expect(items(draftFromTables(readPptx(pptx).tables))).toEqual(EXPECTED);

    const rtf = `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}Packing list\\par ${ROWS.map((r) => `\\trowd ${r.map((c) => `${c.replace(/\\/g, "")}\\cell `).join("")}\\row `).join("")}\\pard Thanks\\par}`;
    const rr = readRtf(rtf);
    expect(rr.text).toContain("Packing list");
    expect(items(draftFromTables(rr.tables))).toEqual(EXPECTED);

    const html = `<html><head><style>td{}</style></head><body><h1>Packing list</h1><table>${ROWS.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join("")}</tr>`).join("")}</table></body></html>`;
    expect(items(draftFromTables(readHtml(html).tables))).toEqual(EXPECTED);

    const json = JSON.stringify({ shipment: { packages: [{ description: "Crate A", dimensions: [120, 80, 100], "gross weight (kg)": 350, qty: 3 }, { description: "Carton B", dimensions: "60 x 40 x 40 cm", "gross weight (kg)": 18, qty: 50 }] } });
    expect(items(draftFromTables(readJson(json).tables))).toEqual(EXPECTED);
  });

  it("e-mails (.eml): reads the attached packing list", async () => {
    const csv = ROWS.map((r) => r.join(",")).join("\r\n");
    const eml = [
      "From: shipper@example.com",
      "Subject: =?UTF-8?B?UGFja2luZyBsaXN0?=",
      'Content-Type: multipart/mixed; boundary="XYZ"',
      "",
      "--XYZ",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Please find the packing list attached.",
      "--XYZ",
      'Content-Type: text/csv; name="pl.csv"',
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="pl.csv"',
      "",
      btoa(csv),
      "--XYZ--",
    ].join("\r\n");
    const parsed = parseEml(eml);
    expect(parsed.texts).toContain("Packing list");
    expect(parsed.attachments[0]!.name).toBe("pl.csv");
    const out = await readCargoFile(file(eml, "fwd.eml"));
    expect(out.kind).toBe("eml");
    expect(items(out.draft)).toEqual(EXPECTED);
  });

  it("Outlook messages (.msg): body table and attachments", async () => {
    const cfb = XLSX.CFB.utils.cfb_new();
    XLSX.CFB.utils.cfb_add(cfb, "/__properties_version1.0", new Uint8Array(32));
    XLSX.CFB.utils.cfb_add(cfb, "/__substg1.0_0037001F", utf16("Packing list"));
    XLSX.CFB.utils.cfb_add(cfb, "/__substg1.0_1000001F", utf16("Hello, details attached."));
    XLSX.CFB.utils.cfb_add(cfb, "/__attach_version1.0_#00000000/__substg1.0_37010102", strToU8(ROWS.map((r) => r.join(";")).join("\n")));
    XLSX.CFB.utils.cfb_add(cfb, "/__attach_version1.0_#00000000/__substg1.0_3707001F", utf16("packing.csv"));
    const msg = u8(XLSX.CFB.write(cfb, { type: "array" }) as Uint8Array);
    const out = await readCargoFile(file(msg, "Shipment.msg"));
    expect(out.kind).toBe("msg");
    expect(out.text).toContain("Packing list");
    expect(items(out.draft)).toEqual(EXPECTED);
  });

  it("zip archives: reads the documents inside", async () => {
    const zip = zipSync({ "docs/": new Uint8Array(), "docs/packing list.csv": strToU8(ROWS.map((r) => r.join(",")).join("\n")), "__MACOSX/._x": strToU8("junk") });
    const out = await readCargoFile(file(zip, "shipment.zip"));
    expect(items(out.draft)).toEqual(EXPECTED);
  });

  it("photos: nothing to read in the browser, handed to the optional AI reader", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const out = await readCargoFile(file(png, "IMG_2041.PNG"));
    expect(out.draft).toBeNull();
    expect(out.aiFile?.mimeType).toBe("image/png");
  });
});

describe("more of the cargo details", () => {
  it("reads sizes written in other ways, but not dates", () => {
    expect(parseDims("L120 x W80 x H100 cm")).toEqual({ l: 120, w: 80, h: 100, unit: "cm" });
    expect(parseDims("120L x 80W x 100H cm")).toMatchObject({ l: 120, w: 80, h: 100, unit: "cm" });
    expect(parseDims("L: 120cm, W: 80cm, H: 100cm")).toMatchObject({ l: 120, w: 80, h: 100, unit: "cm" });
    expect(parseDims("Length 1.2 m Width 0.8 m Height 1 m")).toMatchObject({ l: 1.2, w: 0.8, h: 1, unit: "m" });
    expect(parseDims("Invoice date 12/08/2026")).toBeNull();
  });

  it("reads handling marks", () => {
    expect(handlingFromText("Fragile — DO NOT STACK")).toEqual({ stackable: false });
    expect(handlingFromText("Stack max 3 high")).toEqual({ stackable: true, maxLayers: 3 });
    expect(handlingFromText("Max 2 tiers, do not rotate")).toEqual({ stackable: true, maxLayers: 2, rotate: false });
  });

  it("reads stacking, layers, top load, rotation and unit columns", () => {
    const csv = [
      "Item,Length,Width,Height,UOM,Weight,Wt unit,Qty,Stackable,Max layers,Top load,Rotation,Remarks",
      "Drums,600,600,900,mm,180,kg,40,Yes,2,200,Allowed,",
      "Glass panels,2400,100,1800,mm,95,kg,10,No,,,Not allowed,Fragile",
      "Spares box,24,16,12,in,40,lb,5,,,,,do not stack",
    ].join("\n");
    const { items: cargo } = toCargoItems(draftFromTables(readCsv(csv).tables)!);
    expect(cargo.map((c) => [c.name, c.length, c.width, c.height, c.weight, c.stackable, c.maxLayers, c.maxTopLoad, c.rotate])).toEqual([
      ["Drums", 60, 60, 90, 180, true, 2, 200, true],
      ["Glass panels", 240, 10, 180, 95, false, 2, 0, false],
      ["Spares box", 61, 40.6, 30.5, 18.14, false, 2, 0, true],
    ]);
  });

  it("reads form-style documents (Length: … Weight: …), one item per block", () => {
    const text = [
      "Booking request",
      "Description: Pump spares crate",
      "Length: 120 cm",
      "Width: 80 cm",
      "Height: 100 cm",
      "Gross weight: 350 kg each",
      "Quantity: 3 crates",
      "Remarks: do not stack",
      "",
      "Description: Generator",
      "Dimensions: 3.2 x 1.4 x 1.9 m",
      "Weight: 2.5 t",
      "Quantity: 1",
    ].join("\n");
    const d = draftFromKeyValues(text)!;
    const { items: cargo } = toCargoItems(d);
    expect(cargo.map((c) => [c.name, c.length, c.width, c.height, c.weight, c.quantity, c.stackable])).toEqual([
      ["Pump spares crate", 120, 80, 100, 350, 3, false],
      ["Generator", 320, 140, 190, 2500, 1, false],
    ]);
    expect(bestDraft([], text)?.rows).toHaveLength(2);
  });

  it("guesses columns from their contents when the headings aren't recognised (and when there's no header)", () => {
    const t = readCsv("Ref,Pieces,Measure,Mass\nA-1,4,120*100*140 cm,480\nB-2,12,60*40*40 cm,18\n").tables[0]!;
    const d = bestDraft([t], "")!;
    expect(d.source).toContain("guessed from their contents");
    expect(toCargoItems(d).items.map((i) => [i.name, i.length, i.width, i.height, i.weight, i.quantity])).toEqual([
      ["A-1", 120, 100, 140, 480, 4],
      ["B-2", 60, 40, 40, 18, 12],
    ]);
    const noHeader = readCsv("Crate A;3;120 x 80 x 100 cm;350 kg\nCarton B;50;60 x 40 x 40 cm;18 kg\n").tables[0]!;
    expect(items(bestDraft([noHeader], ""))).toEqual(EXPECTED);
  });

  it("reads an RTF booking form", () => {
    const rtf = "{\\rtf1\\ansi{\\fonttbl{\\f0 Calibri;}}\\pard Booking request\\par Description: Pump spares crate\\par Length: 120 cm\\par Width: 80 cm\\par Height: 100 cm\\par Gross weight: 350 kg each\\par Quantity: 3\\par Remarks: do not stack\\par}";
    const r = readRtf(rtf);
    const d = bestDraft(r.tables, r.text)!;
    expect(toCargoItems(d).items.map((i) => [i.name, i.length, i.width, i.height, i.weight, i.quantity, i.stackable])).toEqual([["Pump spares crate", 120, 80, 100, 350, 3, false]]);
  });

  it("lets the visitor match columns the reader doesn't recognise", () => {
    const t = readCsv("Col A,Col B,Col C,Col D\nCrate A,3,120x80x100 cm,350\nCarton B,50,60x40x40 cm,18\n").tables[0]!;
    expect(draftFromTables([t])).toBeNull();
    expect(guessMapping(t, 0)).toEqual([null, null, null, null]);
    // The column panel starts from the content-based guess…
    expect(inferMapping(t, 0)).toEqual(["name", "qty", "dims", "weight"]);
    // …and reads exactly the columns the visitor chooses.
    const d = draftWithMapping(t, 0, ["name", "qty", "dims", "weight"])!;
    expect(items(d)).toEqual(EXPECTED);
    expect(d.source).toContain("matched by you");
  });

  it("applies the visitor's unit change to every line, over units read per line", () => {
    const d = fromAiItems([{ name: "Box", length: 600, width: 400, height: 300, dimensionUnit: "mm", weight: 20, weightUnit: "kg", weightIsTotalForLine: false, quantity: 2, packageType: "carton", stackable: null, maxLayers: null, maxTopLoad: null, rotationAllowed: null }]);
    expect(toCargoItems(d).items[0]!.length).toBe(60);
    expect(toCargoItems(d, { ...d, dimUnit: "cm", override: { dim: true } }).items[0]!.length).toBe(600);
  });
});
