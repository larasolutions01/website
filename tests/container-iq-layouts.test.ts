/**
 * ContainerIQ — package sizes from many document layouts, end to end through the
 * same reader the website uses (readCargoFile → best draft → cargo rows in cm/kg).
 * Each case is a small file in a layout seen on real packing lists, invoices,
 * booking notes and e-mails; none of them is one of the files used to build the reader.
 */
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readCargoFile } from "@/lib/container-iq/import/read-file";
import { toCargoItems } from "@/lib/container-iq/import/extract";

type Expect = { l: number; w: number; h: number; kg?: number; qty?: number }[];

async function read(content: string | Uint8Array, name: string) {
  const out = await readCargoFile(new File([typeof content === "string" ? content : content.slice()], name));
  expect(out.draft, `${name}: no cargo lines found`).not.toBeNull();
  const d = out.draft!;
  return toCargoItems(d, { dimUnit: d.dimUnit, weightUnit: d.weightUnit, weightIsTotal: d.weightIsTotal, fillSize: null }).items;
}

function check(items: Awaited<ReturnType<typeof read>>, want: Expect) {
  expect(items.map((i) => ({ l: i.length, w: i.width, h: i.height, ...(want[0]?.kg !== undefined ? { kg: i.weight } : {}), ...(want[0]?.qty !== undefined ? { qty: i.quantity } : {}) }))).toEqual(want);
}

const xlsx = (rows: (string | number)[][], sheet = "Sheet1") => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
};

describe("size formats in one cell", () => {
  const cases: [string, string, Expect][] = [
    ["x with spaces", "120 x 80 x 100", [{ l: 120, w: 80, h: 100 }]],
    ["asterisks", "120*80*100", [{ l: 120, w: 80, h: 100 }]],
    ["unicode times", "120×80×100", [{ l: 120, w: 80, h: 100 }]],
    ["upper-case X and MM", "1200 X 1000 X 1100 MM", [{ l: 120, w: 100, h: 110 }]],
    ["unit after every number", "120cm x 80cm x 100cm", [{ l: 120, w: 80, h: 100 }]],
    ["labelled", "L120 W80 H100", [{ l: 120, w: 80, h: 100 }]],
    ["labelled with colons", "L: 120 cm, W: 80 cm, H: 100 cm", [{ l: 120, w: 80, h: 100 }]],
    ["suffix letters", "120L x 80W x 100H cm", [{ l: 120, w: 80, h: 100 }]],
    ["inch marks", '48" x 40" x 36"', [{ l: 121.9, w: 101.6, h: 91.4 }]],
    ["metres", "1.2m x 0.8m x 1.0m", [{ l: 120, w: 80, h: 100 }]],
    ["comma decimals", "1,20 x 0,80 x 1,00 m", [{ l: 120, w: 80, h: 100 }]],
    ["thousands separators", "1,200 x 1,000 x 1,100 mm", [{ l: 120, w: 100, h: 110 }]],
    ["plural units", "120 x 80 x 100 cms", [{ l: 120, w: 80, h: 100 }]],
    ["unit in brackets", "120 x 80 x 100 (cm)", [{ l: 120, w: 80, h: 100 }]],
    ["slashes with a unit", "120/80/100 cm", [{ l: 120, w: 80, h: 100 }]],
    ["hyphens with a unit", "120-80-100 cm", [{ l: 120, w: 80, h: 100 }]],
    ["by", "120 by 80 by 100 cm", [{ l: 120, w: 80, h: 100 }]],
    ["drum diameter", "Ø60 x 90 cm", [{ l: 60, w: 60, h: 90 }]],
    ["dia and height", "Dia 60 x H 90 cm", [{ l: 60, w: 60, h: 90 }]],
  ];
  for (const [label, cell, want] of cases)
    it(label, async () => {
      check(await read(`Description,Dimensions,Gross Weight (kg),Qty\nCrate A,"${cell.replace(/"/g, '""')}",450,2\n`, `${label}.csv`), want);
    });
});

describe("size columns and header wordings", () => {
  const cases: [string, string, Expect][] = [
    ["Carton Meas.", "Item,Carton Meas. (cm),G.W. (kg),Ctns\nShoes,60x40x35,12,50\n", [{ l: 60, w: 40, h: 35, kg: 12, qty: 50 }]],
    ["Pkg Size", "Description,Pkg Size (mm),Weight/Pkg (kg),No. of Pkgs\nPump,800 x 600 x 700,220,3\n", [{ l: 80, w: 60, h: 70, kg: 220, qty: 3 }]],
    ["L*W*H column", "Goods,L*W*H (CM),GW KGS,QTY\nValves,100*80*60,300,4\n", [{ l: 100, w: 80, h: 60, kg: 300, qty: 4 }]],
    ["Length Breadth Height", "Item,Length,Breadth,Height,Unit,Weight (kg),Qty\nPanel,240,120,15,cm,85,10\n", [{ l: 240, w: 120, h: 15, kg: 85, qty: 10 }]],
    ["W x D x H", "Product,Dimensions W x D x H (mm),Weight (kg),Qty\nCabinet,600 x 500 x 1800,95,6\n", [{ l: 60, w: 50, h: 180, kg: 95, qty: 6 }]],
    ["H x W x L order", "Product,Size H x W x L (cm),Weight (kg),Qty\nTank,150 x 100 x 200,400,1\n", [{ l: 200, w: 100, h: 150, kg: 400, qty: 1 }]],
    ["Depth column", "Product,Width (cm),Depth (cm),Height (cm),Weight (kg),Qty\nRack,200,60,220,150,2\n", [{ l: 200, w: 60, h: 220, kg: 150, qty: 2 }]],
    ["Unit column", "Item,L,W,H,UOM,Kgs,Pcs\nBox,24,16,12,inch,20,30\n", [{ l: 61, w: 40.6, h: 30.5, kg: 20, qty: 30 }]],
    ["separate unit cells", "Item,Length,Width,Height,Gross Wt,Qty\nCrate,1.5 m,1.2 m,1.1 m,640 kg,2\n", [{ l: 150, w: 120, h: 110, kg: 640, qty: 2 }]],
    ["pounds and inches", "Item,Dims (in),Weight (lbs),Qty\nCrate,48 x 40 x 50,1100,2\n", [{ l: 121.9, w: 101.6, h: 127, kg: 498.95, qty: 2 }]],
    ["Measurement header", "Marks,Description,Measurement,Gross Weight,Packages\nM1,Spare parts,120x100x90 CM,800 KGS,1\n", [{ l: 120, w: 100, h: 90, kg: 800, qty: 1 }]],
  ];
  for (const [label, csv, want] of cases)
    it(label, async () => {
      check(await read(csv, `${label}.csv`), want);
    });
});

describe("documents without a size table", () => {
  it("free-text lines in an e-mail", async () => {
    const text = "Hi team,\n\nPlease quote for the following:\n4 crates 120x80x100cm 450kg each\n2 pallets @ 120 x 100 x 150 cm, 600 kg\n\nThanks";
    check(await read(text, "enquiry.txt"), [
      { l: 120, w: 80, h: 100, kg: 450, qty: 4 },
      { l: 120, w: 100, h: 150, kg: 600, qty: 2 },
    ]);
  });

  it("a key-value form for one package", async () => {
    const text = "SHIPMENT DETAILS\nCommodity: Industrial pump\nNo. of packages: 2\nPackage type: Wooden crate\nLength: 150 cm\nWidth: 110 cm\nHeight: 120 cm\nGross weight per package: 780 kg\n";
    check(await read(text, "booking.txt"), [{ l: 150, w: 110, h: 120, kg: 780, qty: 2 }]);
  });

  it("repeated item blocks (one package after another)", async () => {
    const text = [
      "Package 1",
      "Description: Control panel",
      "Dimensions: 200 x 80 x 210 cm",
      "Gross weight: 650 kg",
      "",
      "Package 2",
      "Description: Cable drums",
      "Dimensions: 120 x 120 x 100 cm",
      "Gross weight: 900 kg",
      "Quantity: 3",
    ].join("\n");
    check(await read(text, "packages.txt"), [
      { l: 200, w: 80, h: 210, kg: 650, qty: 1 },
      { l: 120, w: 120, h: 100, kg: 900, qty: 3 },
    ]);
  });

  it("sizes inside the description of a table without a size column", async () => {
    check(await read("Description,Qty,Gross Weight (kg)\nWooden case 110 x 90 x 75 cm,3,210\n", "nosize.csv"), [{ l: 110, w: 90, h: 75, kg: 210, qty: 3 }]);
  });
});

describe("other file types", () => {
  it("an HTML e-mail table", async () => {
    const html = "<html><body><p>Dear sir,</p><table><tr><th>Item</th><th>Size (cm)</th><th>Weight (kg)</th><th>Qty</th></tr><tr><td>Motor</td><td>90 x 60 x 70</td><td>320</td><td>2</td></tr></table></body></html>";
    check(await read(html, "mail.html"), [{ l: 90, w: 60, h: 70, kg: 320, qty: 2 }]);
  });

  it("a workbook whose first sheet is a cover page", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["EXPORT DOCUMENTS"], ["Exporter", "ABC Exports"], ["Invoice", "INV-77"]]), "Cover");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Sl No", "Description", "Box Size (cm)", "Gross Wt (kg)", "Boxes"], [1, "Textiles", "60 x 45 x 40", 22, 120], [2, "Garments", "55 x 40 x 35", 15, 80]]), "Packing List");
    const bytes = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    check(await read(bytes, "export.xlsx"), [
      { l: 60, w: 45, h: 40, kg: 22, qty: 120 },
      { l: 55, w: 40, h: 35, kg: 15, qty: 80 },
    ]);
  });

  it("an Excel sheet with L, W and H under a merged 'Dimensions (cm)' heading", async () => {
    const bytes = xlsx([
      ["PACKING LIST"],
      ["Item", "Dimensions (cm)", "", "", "Gross Wt (kg)", "Qty"],
      ["", "L", "W", "H", "", ""],
      ["Generator", 250, 110, 160, 1800, 1],
    ]);
    check(await read(bytes, "gen.xlsx"), [{ l: 250, w: 110, h: 160, kg: 1800, qty: 1 }]);
  });

  it("JSON from another system", async () => {
    const json = JSON.stringify({ packages: [{ description: "Server rack", length_cm: 120, width_cm: 60, height_cm: 200, weight_kg: 180, quantity: 4 }] });
    check(await read(json, "export.json"), [{ l: 120, w: 60, h: 200, kg: 180, qty: 4 }]);
  });
});

describe("never inventing a size", () => {
  it("ignores dates, phone numbers, HS codes, product grades and grain ranges", async () => {
    const items = await read(
      'Description,HS Code,Qty,Gross Weight (kg)\n"Ceramic balls 1/8"" (3mm), range 2-4mm, made 12/08/2026",69091900,2,2100\n"Call +91 98200 12345 for delivery",,1,10\n',
      "nosize-noise.csv",
    );
    for (const it of items) expect([it.length, it.width, it.height].every((v) => Number.isNaN(v))).toBe(true);
  });
});

describe("harder layouts", () => {
  it("PDF-style text lines with case numbers, CMS and KGS", async () => {
    const text = "PACKING LIST\nCASE NO. 1  120X80X100 CMS  G.W. 450 KGS\nCASE NO. 2  90X70X60 CMS  G.W. 210 KGS\nTOTAL G.W. 660 KGS";
    check(await read(text, "cases.txt"), [
      { l: 120, w: 80, h: 100, kg: 450, qty: 1 },
      { l: 90, w: 70, h: 60, kg: 210, qty: 1 },
    ]);
  });

  it("a value on the line after its label", async () => {
    const text = "Commodity:\nTransformer spares\nDimensions:\n120 x 80 x 100 cm\nGross weight:\n450 kg\nPackages:\n2";
    check(await read(text, "nextline.txt"), [{ l: 120, w: 80, h: 100, kg: 450, qty: 2 }]);
  });

  it("feet", async () => {
    check(await read("Item,Size,Weight (kg),Qty\nMachine,10 ft x 8 ft x 7 ft,5200,1\n", "feet.csv"), [{ l: 304.8, w: 243.8, h: 213.4, kg: 5200, qty: 1 }]);
  });

  it("size and weight in one cell", async () => {
    check(await read("Package,Details,Qty\nCrate,120x80x100 cm / 450 kg,2\n", "onecell.csv"), [{ l: 120, w: 80, h: 100, kg: 450, qty: 2 }]);
  });

  it("the unit stated only in a footnote", async () => {
    check(await read("Item,Dimensions,Gross Wt (kg),Qty\nBox,600 x 400 x 400,18,40\n\nNote: all dimensions in mm\n", "footnote.csv"), [{ l: 60, w: 40, h: 40, kg: 18, qty: 40 }]);
  });

  it("a transposed table (fields as rows, packages as columns)", async () => {
    const csv = "Package,1,2\nDescription,Pump,Motor\nLength (cm),150,90\nWidth (cm),110,60\nHeight (cm),120,70\nGross weight (kg),780,320\nQuantity,1,2\n";
    check(await read(csv, "transposed.csv"), [
      { l: 150, w: 110, h: 120, kg: 780, qty: 1 },
      { l: 90, w: 60, h: 70, kg: 320, qty: 2 },
    ]);
  });

  it("Spanish headings", async () => {
    check(await read("Descripción,Largo (cm),Ancho (cm),Alto (cm),Peso bruto (kg),Cantidad\nCaja,60,40,40,18,30\n", "es.csv"), [{ l: 60, w: 40, h: 40, kg: 18, qty: 30 }]);
  });

  it("French headings", async () => {
    check(await read("Désignation,Longueur (cm),Largeur (cm),Hauteur (cm),Poids brut (kg),Quantité\nPalette,120,80,150,500,4\n", "fr.csv"), [{ l: 120, w: 80, h: 150, kg: 500, qty: 4 }]);
  });

  it("German headings", async () => {
    check(await read("Bezeichnung,Länge (cm),Breite (cm),Höhe (cm),Bruttogewicht (kg),Menge\nKiste,100,80,90,300,2\n", "de.csv"), [{ l: 100, w: 80, h: 90, kg: 300, qty: 2 }]);
  });

  it("several packages on one line ('2 @ ...')", async () => {
    check(await read("Please book: 3 @ 120 x 100 x 160 cm, 700 kg each", "at.txt"), [{ l: 120, w: 100, h: 160, kg: 700, qty: 3 }]);
  });
});
