/**
 * ContainerIQ import — turn tables or text from a packing list into cargo rows.
 *
 * Deterministic and explainable: find the header row (description, dimensions,
 * weight, quantity…), map each column, detect units from the headers (or infer
 * them from the numbers, flagged as an assumption), and skip totals rows.
 * The visitor always reviews the result — and can change the units — before
 * anything is added to the cargo list.
 */
import { blankCargo, LIMITS, newCargoId, type CargoCategory, type CargoItem } from "../cargo";
import type { Table } from "./readers";

export type DimUnit = "mm" | "cm" | "m" | "in" | "ft";
export type WeightUnit = "kg" | "lb" | "t";
export const DIM_UNITS: DimUnit[] = ["mm", "cm", "m", "in", "ft"];
export const WEIGHT_UNITS: WeightUnit[] = ["kg", "lb", "t"];
export const DIM_TO_CM: Record<DimUnit, number> = { mm: 0.1, cm: 1, m: 100, in: 2.54, ft: 30.48 };
export const WEIGHT_TO_KG: Record<WeightUnit, number> = { kg: 1, lb: 0.45359237, t: 1000 };

/** One cargo line as written in the document (before unit conversion). */
export interface RawCargo {
  name: string;
  length: number | null;
  width: number | null;
  height: number | null;
  /** Unit written in this row's own cell (e.g. "120 x 80 x 100 cm"), if any. */
  dimUnit: DimUnit | null;
  weight: number | null;
  weightUnit: WeightUnit | null;
  /** True when this row's weight is the total for the line (null = use the draft setting). */
  weightIsTotal: boolean | null;
  quantity: number | null;
  category: CargoCategory | null;
  stackable: boolean | null;
  /** Most units in one stack (implies stackable when above 1). */
  maxLayers?: number | null;
  /** Most weight allowed on top of one unit, in the line's weight unit. */
  maxTopLoad?: number | null;
  /** False when the document says the cargo mustn't be turned. */
  rotate?: boolean | null;
  /** The document's line / serial number ("6"), shown in front of the name. */
  ref?: string | null;
  /** The quantity counts items (NOS / EA / sets) packed in this line's one package, not packages. */
  qtyIsItems?: boolean;
}

export interface ImportDraft {
  rows: RawCargo[];
  dimUnit: DimUnit;
  dimUnitAssumed: boolean;
  weightUnit: WeightUnit;
  weightUnitAssumed: boolean;
  /** Weight column holds the line total (true) or the weight per unit (false). */
  weightIsTotal: boolean;
  weightBasisAssumed: boolean;
  method: "table" | "text" | "ai";
  /** Human description of where the rows came from. */
  source: string;
  notes: string[];
}

export interface ImportSettings {
  dimUnit: DimUnit;
  weightUnit: WeightUnit;
  weightIsTotal: boolean;
  /** Size of one package (in dimUnit) for lines the document gives no size for. */
  fillSize?: { l: number; w: number; h: number } | null;
  /** Settings the visitor changed in the review: these then apply to every line, over units read per line. */
  override?: { dim?: boolean; weight?: boolean; basis?: boolean };
}

// ── Numbers, dimensions, units ───────────────────────────────────────────────

/** Parse "1,200.5", "1.200,5", "12,5", "1 200", "18 kg" → number (null if none). */
export function parseNum(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = String(raw).replace(/ /g, " ").trim();
  const m = s.match(/-?\d{1,3}(?: \d{3})+(?:[.,]\d+)?|-?\d[\d.,]*(?:[eE][-+]?\d+)?/);
  if (!m) return null;
  let t = m[0].replace(/ /g, "");
  if (/[eE]/.test(t)) {
    const n = Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  t = t.replace(/[.,]+$/, "");
  const lastComma = t.lastIndexOf(",");
  const lastDot = t.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) t = lastComma > lastDot ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (lastComma > -1) t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(/,/g, ".");
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const UNIT_TOKEN = String.raw`(mm|cms?|mtrs?|meters?|metres?|m|inch(?:es)?|ins?|"|ft|feet|')?`;
export function unitOf(token: string | undefined | null): DimUnit | null {
  if (!token) return null;
  const t = token.toLowerCase();
  if (t === "mm") return "mm";
  if (t.startsWith("cm")) return "cm";
  if (t === "m" || t.startsWith("mtr") || t.startsWith("met")) return "m";
  if (t.startsWith("in") || t === '"') return "in";
  if (t === "ft" || t === "feet" || t === "'") return "ft";
  return null;
}

// A decimal comma has 1–2 digits after it ("1,2 m"); "4,120" is a thousands separator or two CSV values.
const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+|,\d{1,2}(?!\d))?)`;
// No "/" here: "12/08/2026" is a date, not a size.
const SEP = String.raw`\s*(?:[x×X*✕]|by)\s*`;
const DIMS_PLAIN = new RegExp(`${NUM}\\s*${UNIT_TOKEN}${SEP}${NUM}\\s*${UNIT_TOKEN}${SEP}${NUM}\\s*${UNIT_TOKEN}`, "i");
// "120L x 80W x 100H cm"
const DIMS_SUFFIX = new RegExp(`${NUM}\\s*${UNIT_TOKEN}\\s*L${SEP}${NUM}\\s*${UNIT_TOKEN}\\s*[WB]${SEP}${NUM}\\s*${UNIT_TOKEN}\\s*H\\b\\s*${UNIT_TOKEN}`, "i");
// "L 120 W 80 H 100 cm", "L: 120cm, W: 80cm, H: 100cm", "Length 1.2 m Width 0.8 m Height 1 m"
const DIMS_LABELLED = new RegExp(
  `\\bL(?:ength|en|gth)?\\.?\\s*[:=]?\\s*${NUM}\\s*${UNIT_TOKEN}[\\s,;x×*/-]{0,6}\\b(?:W(?:idth|id)?|B(?:readth)?)\\.?\\s*[:=]?\\s*${NUM}\\s*${UNIT_TOKEN}[\\s,;x×*/-]{0,6}\\bH(?:eight|t|gt)?\\.?\\s*[:=]?\\s*${NUM}\\s*${UNIT_TOKEN}`,
  "i",
);

// "120/80/100 cm", "120-80-100 cm": only with a unit written after the numbers (a date or a "2-4mm" range never matches).
const UNIT_REQUIRED = String.raw`(mm|cms?|mtrs?|meters?|metres?|m|inch(?:es)?|ins?|ft|feet)\b`;
const DIMS_SLASH = new RegExp(`(?<![\\d/.-])${NUM}\\s*([/-])\\s*${NUM}\\s*\\2\\s*${NUM}\\s*\\(?${UNIT_REQUIRED}`, "i");
// A drum, coil or reel: "Ø60 x 90 cm", "Dia 60 x H 90", "D 600 x H 900 mm" → a 60 × 60 square footprint, 90 high.
const DIMS_ROUND = new RegExp(`(?:[Øø⌀]|\\bdia(?:m(?:eter)?)?\\.?|\\bD(?=\\s*[:=]?\\s*\\d))\\s*[:=]?\\s*${NUM}\\s*${UNIT_TOKEN}\\s*(?:[x×X*✕,]|by)?\\s*(?:H(?:eight|t|gt)?\\.?\\s*[:=]?\\s*)?${NUM}\\s*${UNIT_TOKEN}`, "i");

/**
 * Three dimensions from text: "120 x 80 x 100 cm", "1.2×0.8×1.0m", '48"x40"x48"',
 * "120*80*100", "120L x 80W x 100H", "L: 120 W: 80 H: 100 cm", "120/80/100 cm",
 * "Ø60 x 90 cm" → numbers and a unit (if written).
 */
export function parseDims(s: string): { l: number; w: number; h: number; unit: DimUnit | null } | null {
  const slash = s.match(DIMS_SLASH);
  if (slash) {
    const [l, w, h] = [parseNum(slash[1]), parseNum(slash[3]), parseNum(slash[4])];
    if (l && w && h) return { l, w, h, unit: unitOf(slash[5]) };
  }
  const round = s.match(DIMS_ROUND);
  if (round && !DIMS_PLAIN.test(s)) {
    const [d, h] = [parseNum(round[1]), parseNum(round[3])];
    if (d && h) return { l: d, w: d, h, unit: unitOf(round[4]) ?? unitOf(round[2]) };
  }
  for (const re of [DIMS_LABELLED, DIMS_SUFFIX, DIMS_PLAIN]) {
    const m = s.match(re);
    if (!m) continue;
    const l = parseNum(m[1]);
    const w = parseNum(m[3]);
    const h = parseNum(m[5]);
    if (l === null || w === null || h === null || !l || !w || !h) continue;
    return { l, w, h, unit: unitOf(m[7]) ?? unitOf(m[6]) ?? unitOf(m[4]) ?? unitOf(m[2]) };
  }
  return null;
}

/** Unit named in a header or note ("Length (mm)", "all dimensions in inches"). */
export function detectDimUnit(text: string): DimUnit | null {
  const s = text.toLowerCase();
  if (/\bmm\b|millimet/.test(s)) return "mm";
  if (/\bcms?\b|centimet/.test(s)) return "cm";
  if (/\binch(es)?\b|\(in\.?\)|\bins?\.\B|\d\s*"\s*[x×*]/.test(s)) return "in";
  if (/\bfeet\b|\bft\b/.test(s)) return "ft";
  if (/\(m\)|\bmtrs?\b|\bmet(er|re)s?\b|\[m\]/.test(s)) return "m";
  return null;
}

export function detectWeightUnit(text: string): WeightUnit | null {
  const s = text.toLowerCase();
  if (/\blbs?\b|\bpounds?\b/.test(s)) return "lb";
  if (/\bkgs?\b|\bkilo/.test(s)) return "kg";
  if (/\btonnes?\b|\btons?\b|\(t\)|\bmt\b/.test(s)) return "t";
  // A value cell with the number removed: "2.5 t" → " t"
  if (/^\s*t\.?\s*$/.test(s)) return "t";
  return null;
}

export function categoryOf(text: string): CargoCategory | null {
  const s = text.toLowerCase();
  if (/\bpallets?\b|\bplts?\b|\bskids?\b/.test(s)) return "pallet";
  if (/\bcrates?\b|\b(wooden|wood|plywood|timber)\s*(box|boxes|case|cases)?\b|\bcases?\b|\bskid\s*box/.test(s)) return "crate";
  if (/\bcartons?\b|\bctns?\b|\bboxe?s?\b/.test(s)) return "carton";
  return null;
}

const yesNo = (text: string): boolean | null => {
  const s = text.trim().toLowerCase();
  if (!s) return null;
  if (/^(no|n|false|0|non|not|x|✗|✘|fixed|never|prohibited|forbidden)\b/.test(s) || /non[- ]?stack|not allowed|do not/.test(s)) return false;
  if (/^(yes|y|true|1|ok|✓|✔|allowed|permitted|possible)\b/.test(s) || /stackable/.test(s)) return true;
  return null;
};

/**
 * Handling marks anywhere in a line or remark: "Do not stack", "Non-stackable",
 * "Stack max 3 high", "Max 2 tiers", "Do not rotate", "Fixed orientation".
 * ("This side up" needs nothing: cargo is always kept upright.)
 */
export function handlingFromText(text: string): { stackable?: boolean; maxLayers?: number; rotate?: boolean } {
  const s = text.toLowerCase();
  const out: { stackable?: boolean; maxLayers?: number; rotate?: boolean } = {};
  if (/do\s*n[o']?t\s*stack|non[-\s]?stack(able)?|not\s*stackable|no\s*stack(ing)?\b|stacking\s*(not\s*allowed|prohibited)/.test(s)) out.stackable = false;
  else {
    const m =
      s.match(/(?:stack(?:able|ing)?|max(?:imum)?)\s*(?:up\s*to|max\.?|:)?\s*(\d{1,2})\s*(?:high|tiers?|layers?|levels?|x\b)/) ?? s.match(/\b(\d{1,2})\s*(?:high|tiers?|layers?)\s*(?:max|stack|stacking)/);
    if (m) {
      out.maxLayers = Number(m[1]);
      out.stackable = out.maxLayers > 1;
    } else if (/\bstackable\b|can\s*be\s*stacked|stacking\s*allowed/.test(s)) out.stackable = true;
  }
  if (/do\s*n[o']?t\s*(turn|rotate)|no\s*rotation|not\s*rotatable|fixed\s*orientation|rotation\s*(not\s*allowed|prohibited)/.test(s)) out.rotate = false;
  return out;
}

// ── Header recognition ───────────────────────────────────────────────────────

export type Field =
  | "name"
  | "dims"
  | "length"
  | "width"
  | "height"
  | "weight"
  | "netWeight"
  | "totalWeight"
  | "qty"
  | "category"
  | "stackable"
  | "maxLayers"
  | "topLoad"
  | "rotate"
  | "dimUnitCol"
  | "weightUnitCol"
  | "remarks"
  | "ref"
  | "cbm";

/** Choices for matching columns by hand (in the order shown). */
export const MAPPABLE: { field: Field; label: string }[] = [
  { field: "name", label: "Description / name" },
  { field: "ref", label: "Item no. / reference" },
  { field: "qty", label: "Quantity (packages)" },
  { field: "dims", label: "Size L × W × H (one cell)" },
  { field: "length", label: "Length" },
  { field: "width", label: "Width" },
  { field: "height", label: "Height" },
  { field: "weight", label: "Weight per package" },
  { field: "totalWeight", label: "Total weight of the line" },
  { field: "netWeight", label: "Net weight" },
  { field: "category", label: "Package type" },
  { field: "stackable", label: "Stackable (yes/no)" },
  { field: "maxLayers", label: "Max layers / tiers" },
  { field: "topLoad", label: "Max load on top" },
  { field: "rotate", label: "Rotation allowed" },
  { field: "dimUnitCol", label: "Size unit (cm, mm, in…)" },
  { field: "weightUnitCol", label: "Weight unit (kg, lb…)" },
  { field: "remarks", label: "Remarks / handling" },
];

const norm = (h: string) =>
  h
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_+/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** What a header cell describes (null if nothing we use). */
export function classifyHeader(h: string): Field | null {
  const s = norm(h);
  if (!s || s.length > 60) return null;
  // A document title ("PACKING LIST", "Commercial Invoice") above the table is not a column heading.
  if (/^(detailed )?(packing|packaging|weight) (list|specification|details)\b|^(commercial |proforma |tax )?invoice\b|^delivery (note|challan)\b/.test(s)) return null;
  if (/^(uom|u\/m|unit|units? of measure(ment)?|dim\.? ?unit|dimension unit|size unit|measure(ment)? unit|unit of dimension)$/.test(s)) return "dimUnitCol";
  if (/^(weight|wt\.?|gw|g\.w\.?|mass) ?(unit|uom)$/.test(s)) return "weightUnitCol";
  // Common headings in Spanish, French, German, Italian and Portuguese.
  if (/^(largo|longitud|longueur|l[äa]nge|laenge|lunghezza|comprimento)(?![a-z])/.test(s)) return "length";
  if (/^(ancho|anchura|largeur|breite|larghezza|largura)(?![a-z])/.test(s)) return "width";
  if (/^(alto|altura|hauteur|h[öo]he|hoehe|altezza)(?![a-z])/.test(s)) return "height";
  if (/^(dimensiones|abmessungen|ma[ßs]e|misure|medidas|dimens[õo]es)(?![a-z])/.test(s)) return "dims";
  if (/peso|poids|gewicht/.test(s)) return /\b(neto|net|netto)\b|nettogewicht/.test(s) ? "netWeight" : /\b(total|gesamt)\b|gesamtgewicht/.test(s) ? "totalWeight" : "weight";
  if (/^(cantidad|quantit[ée]|menge|anzahl|quantit[àa]|quantidade|bultos|colis|st[üu]ck(zahl)?)(?![a-z])/.test(s)) return "qty";
  if (/^(descripci[óo]n|d[ée]signation|bezeichnung|beschreibung|descrizione|descri[çc][ãa]o|art[íi]culo|produit|producto|artikel|ware|mercanc[íi]a|marchandise)(?![a-z])/.test(s)) return "name";
  if (/top ?load|load on top|max\.? ?(top|load on)|superimposed/.test(s)) return "topLoad";
  if (/\b(max(imum)?\.? ?)?(layers?|tiers?)\b|stack(ing)? ?(limit|max|level|layers?|tiers?)|max\.? ?stack/.test(s)) return "maxLayers";
  if (/rotat|turnable|orientation/.test(s)) return "rotate";
  if (/^(remarks?|notes?|handling|instructions?|comments?|special (handling|instructions?)|marking)\b/.test(s)) return "remarks";
  // "Item No." / "Sr. No." / "Pos." — a line reference, kept in front of the name.
  if (/^(item|sr|sl|s|serial|line|pos(ition)?|ref(erence)?)\.? ?(no|nr|#|number|num)\.?$|^#$/.test(s)) return "ref";
  // Net weight written short: "Nt. Wt", "Net Wt", "N.W."
  if (/^n(e)?t\.? ?(wt|weight)\b|^n\.? ?w\.?$/.test(s)) return "netWeight";
  const weighty = /\b(weight|wt|g\.?\s?w\.?|gw|gross|kgs?|kilos?|lbs?|pounds?|mass)\b/.test(s);
  // "Total Gross Wt./Per Box" is the weight of one box, whatever else the heading says.
  if (weighty && /\b(per|each|single)\b|\/\s*(ctn|carton|pc|pcs|piece|pkg|package|unit|box|pallet|crate|case)\b/.test(s)) return /\bnet\b|\bn\.?\s?w\b/.test(s) ? "netWeight" : "weight";
  if (/\b(total|ttl|sum)\b/.test(s) && weighty) return "totalWeight";
  if (/dimension|\bdims?\b|\bsize\b|measurement|\bl\s*[x×*/]\s*w\s*[x×*/]\s*h\b|lxwxh|l\.w\.h/.test(s)) return "dims";
  if (/\b(cbm|volume|m3|m³|cu\.?\s?m)\b/.test(s)) return "cbm";
  if (/^(l|len|lgth|length|lenght|long)\b|\blength\b/.test(s)) return "length";
  if (/^(w|wid|width|breadth|b)\b|\bwidth\b|\bbreadth\b/.test(s)) return "width";
  if (/^(h|ht|hgt|height|high)\b|\bheight\b/.test(s)) return "height";
  if (/\bnet\b/.test(s) && /\b(weight|wt|n\.?\s?w)\b/.test(s)) return "netWeight";
  if (/\bn\.?\s?w\.?\b/.test(s)) return "netWeight";
  if (weighty) return "weight";
  if (/\bmarks\b/.test(s)) return "name";
  // "Quantity Mt." / "Qty (kg)" is an amount of goods by weight, not a package count: not used.
  if (/\b(qty|quantity)\b/.test(s) && /\b(mt|mts|tons?|tonnes?|kgs?|lbs?)\b/.test(s)) return null;
  if (/\b(qty|qnty|quantity|quantities|pcs|pieces|packages|pkgs?|no\.?\s*of|number of|cartons|ctns|units|count|nos|boxes|pallets|crates|packs)\b/.test(s)) return "qty";
  if (/stack/.test(s)) return "stackable";
  if (/\b(package type|pkg\.? type|packing|packaging|type of package|unit type|pack type|type)\b/.test(s)) return "category";
  if (/\b(description|desc|item|product|sku|part|cargo|goods|commodity|article|material|name|model|contents)\b/.test(s)) return "name";
  return null;
}

const nameScore = (h: string) => {
  const s = norm(h);
  if (/description|\bdesc\b/.test(s)) return 5;
  if (/goods|commodity|product|cargo|contents/.test(s)) return 4;
  if (/\b(no|number|#|code)\b/.test(s)) return 1;
  if (/item|article|material|model|name/.test(s)) return 3;
  if (/sku|part/.test(s)) return 2;
  return 1;
};

export interface HeaderMap {
  cols: Partial<Record<Field, number>>;
  /** The header text of each mapped column (for unit / basis hints). */
  labels: Partial<Record<Field, string>>;
  score: number;
  /** The table has size columns. Without them, rows still give names, quantities and weights (sizes entered later). */
  hasDims: boolean;
}

/**
 * Map header cells to fields. A cargo header needs size columns plus one more
 * field — or, for packing lists without sizes, a description, a quantity and a
 * weight. Headers with sizes always score higher.
 */
export function mapHeader(cells: string[], fullLabels?: string[]): HeaderMap {
  const cols: HeaderMap["cols"] = {};
  const labels: HeaderMap["labels"] = {};
  cells.forEach((cell, i) => {
    // A column's own heading decides first ("L" under "Dimensions (cm)"); the full heading (with any group
    // heading above it) is the fallback, and is kept as the label so units written there are found.
    const full = fullLabels?.[i] ?? cell ?? "";
    const own = classifyHeader(cell ?? "");
    const f = own ?? classifyHeader(full);
    if (!f) return;
    const label = full || cell;
    if (f === "name") {
      if (cols.name === undefined || nameScore(label) > nameScore(labels.name ?? "")) {
        cols.name = i;
        labels.name = label;
      }
    } else if (cols[f] === undefined || (/\bnet\b/i.test(labels[f] ?? "") && /\bgross\b/i.test(label))) {
      // First column wins — except that a gross weight replaces a net one ("Total Net" then "Total Gross").
      cols[f] = i;
      labels[f] = label;
    }
  });
  // "Width | Depth | Height": depth is the other floor side.
  const depth = cells.findIndex((c, i) => /^(d|dp|dpt|depth)\b|\bdepth\b/.test(norm(c ?? "")) && !Object.values(cols).includes(i));
  if (depth >= 0) {
    if (cols.length === undefined && cols.width !== undefined) {
      cols.length = cols.width;
      labels.length = labels.width;
      cols.width = depth;
      labels.width = cells[depth];
    } else if (cols.length === undefined && cols.height !== undefined) {
      cols.length = depth;
      labels.length = cells[depth];
    } else if (cols.width === undefined && cols.length !== undefined) {
      cols.width = depth;
      labels.width = cells[depth];
    }
  }
  // "Size L x W x H" over three columns of plain numbers (a merged heading, so the next two headings are empty).
  if (cols.dims !== undefined && cols.length === undefined && cols.width === undefined && cols.height === undefined) {
    const d = cols.dims;
    const blank = (j: number) => !(cells[j] ?? "").trim() && !(fullLabels?.[j] ?? "").trim();
    if (d + 2 < Math.max(cells.length, fullLabels?.length ?? 0) && blank(d + 1) && blank(d + 2)) {
      cols.length = d;
      cols.width = d + 1;
      cols.height = d + 2;
      labels.length = labels.width = labels.height = labels.dims;
    }
  }
  // "Dimensions (mm)" over separate W and H columns: the dimensions column holds the length.
  if (cols.dims !== undefined && cols.length === undefined && (cols.width !== undefined || cols.height !== undefined)) {
    cols.length = cols.dims;
    labels.length = labels.dims;
  }
  const hasDims = cols.dims !== undefined || (cols.length !== undefined && cols.width !== undefined);
  const extras = ["name", "weight", "totalWeight", "netWeight", "qty", "cbm", "category"].filter((f) => cols[f as Field] !== undefined).length;
  const dimsCount = (cols.dims !== undefined ? 1 : 0) + ["length", "width", "height"].filter((f) => cols[f as Field] !== undefined).length;
  const hasWeight = cols.weight !== undefined || cols.totalWeight !== undefined || cols.netWeight !== undefined;
  const sizeless = !hasDims && cols.name !== undefined && cols.qty !== undefined && hasWeight;
  // A real "Description" column beats "Item No." or "Marks" when headers tie.
  const nameBonus = cols.name !== undefined ? nameScore(labels.name ?? "") / 10 : 0;
  return { cols, labels, hasDims, score: hasDims && extras > 0 ? 10 + dimsCount + extras + nameBonus : sizeless ? extras + nameBonus : 0 };
}

const merge2 = (a: string[], b: string[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i] ?? "", b[i] ?? ""].filter(Boolean).join(" "));

/** Best header row in the first 40 rows (also tries two-row headers, e.g. "Dimensions" over "L | W | H"). */
export function findHeader(rows: string[][]): { index: number; span: 1 | 2; map: HeaderMap } | null {
  let best: { index: number; span: 1 | 2; map: HeaderMap } | null = null;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const one = mapHeader(rows[i] ?? []);
    if (one.score && (!best || one.score > best.map.score)) best = { index: i, span: 1, map: one };
    // Two rows only when the upper one is a heading too ("Dimensions (mm)" over L | W | H), not a title such as "PACKING LIST".
    if (rows[i + 1] && (rows[i] ?? []).some((c) => c && classifyHeader(c) !== null)) {
      const two = mapHeader(merge2(rows[i] ?? [], rows[i + 1]!));
      if (two.score && (!best || two.score > best.map.score)) best = { index: i, span: 2, map: two };
    }
  }
  return best;
}

export const TOTAL_ROW = /^\s*((sub|grand|gross|net)\s*-?\s*)?totals?\b|^\s*sum\b|^\s*total\s*:/i;
const PER_UNIT = /\b(per|each|ea|unit|single)\b|\/\s*(ctn|carton|pc|pcs|piece|pkg|package|unit|box|pallet|crate)\b/i;

// ── Tables → draft ───────────────────────────────────────────────────────────

function rowFromCells(cells: string[], map: HeaderMap): RawCargo | null {
  const at = (f: Field) => (map.cols[f] !== undefined ? (cells[map.cols[f]!] ?? "").trim() : "");
  const joined = cells.join(" ").replace(/\s+/g, " ").trim();
  if (!joined) return null;
  const firstText = cells.find((c) => c && c.trim()) ?? "";
  if (TOTAL_ROW.test(firstText) || TOTAL_ROW.test(at("name"))) return null;

  let length: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let dimUnit: DimUnit | null = null;
  if (map.cols.dims !== undefined) {
    const d = parseDims(at("dims"));
    if (d) ({ l: length, w: width, h: height, unit: dimUnit } = d);
    // The heading may say the order ("Size H x W x L", "W x D x H"): height is wherever H is written.
    const order = (map.labels.dims ?? "").toLowerCase().match(/\b([lwhdb])\s*[x×*/]\s*([lwhdb])\s*[x×*/]\s*([lwhdb])\b/);
    if (d && order && order.slice(1).includes("h")) {
      const letters = order.slice(1, 4);
      const vals = [d.l, d.w, d.h];
      const hi = letters.indexOf("h");
      const rest = [0, 1, 2].filter((i) => i !== hi);
      const li = rest.find((i) => letters[i] === "l") ?? rest[0]!;
      height = vals[hi]!;
      length = vals[li]!;
      width = vals[rest.find((i) => i !== li)!]!;
    }
    else {
      // A size cell with three plain numbers ("1.375 1.300 0.600"), e.g. a merged size heading read from a PDF.
      const three = at("dims").match(/^\s*(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s*([a-z]{1,6})?\s*$/i);
      if (three) {
        length = parseNum(three[1]!);
        width = parseNum(three[2]!);
        height = parseNum(three[3]!);
        dimUnit = three[4] ? (unitOf(three[4]) ?? null) : null;
      }
    }
  }
  if (length === null && map.cols.length !== undefined) {
    length = parseNum(at("length"));
    width = parseNum(at("width"));
    height = parseNum(at("height"));
    dimUnit = detectDimUnit(`${at("length")} ${at("width")} ${at("height")}`.replace(/\d+/g, " "));
  }
  // No size columns: a size may still be written in another cell ("Crate 120 x 80 x 100 cm").
  if (length === null && width === null && height === null && !map.hasDims) {
    const d = parseDims(joined);
    if (d) ({ l: length, w: width, h: height, unit: dimUnit } = d);
  }
  const unitCell = at("dimUnitCol");
  if (!dimUnit && unitCell) dimUnit = unitOf(unitCell) ?? detectDimUnit(unitCell);
  let weightCell = map.cols.weight !== undefined ? at("weight") : map.cols.totalWeight !== undefined ? at("totalWeight") : at("netWeight");
  if (!weightCell && map.cols.weight === undefined && map.cols.totalWeight === undefined && map.cols.netWeight === undefined) {
    // Gross weight first ("G.W. 450 KGS"), else the heaviest figure written with a weight unit.
    const all = [...joined.matchAll(/(g\.?\s?w\.?|gross(?:\s+w(?:eigh)?t\.?)?)?\s*[:=]?\s*(\d[\d.,]*)\s*(kgs?|kilograms?|lbs?|pounds?|tonnes?|tons?)\b/gi)];
    const pick = all.find((m) => m[1]) ?? all.sort((a, b) => (parseNum(b[2]) ?? 0) - (parseNum(a[2]) ?? 0))[0];
    if (pick) weightCell = `${pick[2]} ${pick[3]}`;
  }
  if (length === null && width === null && height === null) {
    // A table with size columns: a row without sizes isn't a cargo line. Without size columns, a line needs a weight.
    if (map.hasDims || parseNum(weightCell) === null) return null;
  }
  if ([length, width, height].some((v) => v !== null && v <= 0)) return null;

  const name = at("name") || (map.cols.name === undefined ? cells.find((c) => c && !/^[\d.,\s]+$/.test(c) && !parseDims(c)) ?? "" : "");

  // Stacking and rotation: dedicated columns first, then handling marks anywhere in the line.
  const handling = handlingFromText(joined);
  const stackCell = at("stackable");
  const layersCell = at("maxLayers");
  const layersNum = parseNum(layersCell);
  let stackable = stackCell ? yesNo(stackCell) : null;
  let maxLayers = layersNum !== null && layersNum >= 1 && layersNum <= 50 ? Math.round(layersNum) : null;
  if (stackable === null && stackCell) {
    const n = parseNum(stackCell);
    if (n !== null && n >= 1 && n <= 50) maxLayers ??= Math.round(n); // "Stackable: 3" = up to 3 high
  }
  if (layersCell && layersNum === null) stackable ??= yesNo(layersCell);
  stackable ??= handling.stackable ?? null;
  maxLayers ??= handling.maxLayers ?? null;
  if (maxLayers !== null && stackable === null) stackable = maxLayers > 1;
  const rotateCell = at("rotate");
  const weightUnitCell = at("weightUnitCol");

  return {
    // The document's item number is kept apart and shown in front ("52.3 Tie Rod set"), so lines are easy to match back
    // and identical packages with different numbers can still be combined.
    name: name.replace(/\s+/g, " ").trim(),
    ref: at("ref") && !name.trim().startsWith(at("ref")) ? at("ref") : null,
    length,
    width,
    height,
    dimUnit,
    weight: parseNum(weightCell),
    weightUnit: detectWeightUnit(weightCell.replace(/[\d.,]+/g, " ")) ?? (weightUnitCell ? detectWeightUnit(weightUnitCell) : null),
    weightIsTotal: map.cols.weight === undefined && map.cols.totalWeight !== undefined ? true : null,
    quantity: parseNum(at("qty")),
    // Package type column, else a unit/qty cell ("2 Pallets"), else the description, else the quantity header ("Qty (Ctns)").
    category: categoryOf(at("category")) ?? categoryOf(unitCell) ?? categoryOf(at("qty")) ?? categoryOf(name) ?? categoryOf(map.labels.qty ?? ""),
    stackable,
    maxLayers,
    maxTopLoad: parseNum(at("topLoad")),
    rotate: (rotateCell ? yesNo(rotateCell) : null) ?? handling.rotate ?? null,
  };
}

/** Infer a dimension unit from the numbers when no header says it (flagged as an assumption). */
function inferDimUnit(rows: RawCargo[]): DimUnit {
  const v = rows.flatMap((r) => [r.length, r.width, r.height]).filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return "cm";
  const median = v[Math.floor(v.length / 2)]!;
  return median < 10 ? "m" : median > 300 ? "mm" : "cm";
}

/**
 * Per unit or line total? If the document has a totals row, the weights tell:
 * line totals add up to it directly; per-unit weights add up to it only after
 * multiplying by the quantities.
 */
function basisFromTotal(rows: RawCargo[], total: number | null | undefined): boolean | null {
  if (!total || rows.length < 2 || rows.some((r) => r.weight === null)) return null;
  const close = (a: number) => Math.abs(a - total) <= Math.max(1, total * 0.005);
  const lineTotals = close(rows.reduce((s, r) => s + r.weight!, 0));
  const perUnit = close(rows.reduce((s, r) => s + r.weight! * (r.quantity ?? 1), 0));
  return lineTotals && !perUnit ? true : perUnit && !lineTotals ? false : null;
}

function finishDraft(rows: RawCargo[], hints: { dimText: string; weightText: string; weightLabel: string; docText: string; hasTotalOnly: boolean; totalWeight?: number | null }, method: ImportDraft["method"], source: string, notes: string[]): ImportDraft {
  const headerDim = detectDimUnit(hints.dimText) ?? detectDimUnit(hints.docText.slice(0, 4000));
  const rowsHaveUnits = rows.length > 0 && rows.every((r) => r.dimUnit !== null);
  const headerWeight = detectWeightUnit(hints.weightText) ?? detectWeightUnit(hints.docText.slice(0, 4000));
  const perUnitHint = PER_UNIT.test(hints.weightLabel);
  const totalHint = hints.hasTotalOnly || /\b(total|ttl)\b/i.test(hints.weightLabel);
  const fromTotal = basisFromTotal(rows, hints.totalWeight);
  if (fromTotal === true && !totalHint) notes.push("The weights add up to the document's total, so they were read as the weight of each whole line.");
  // No sizes in the document: the unit only applies to the package size the visitor types, so default to cm.
  const anySizes = rows.some((r) => r.length !== null || r.width !== null || r.height !== null);
  const sizeless = rows.filter((r) => r.length === null && r.width === null && r.height === null).length;
  if (sizeless && !notes.some((n) => n.includes("package sizes"))) notes.push(`${sizeless === rows.length ? "This document doesn't list package sizes" : `${sizeless} line${sizeless === 1 ? " has" : "s have"} no package size`}, so enter the size of one package in the box above (for example your loaded pallet), or fill in each line after adding.`);
  return {
    rows,
    dimUnit: anySizes ? (headerDim ?? inferDimUnit(rows)) : "cm",
    dimUnitAssumed: anySizes && !headerDim && !rowsHaveUnits,
    weightUnit: headerWeight ?? "kg",
    weightUnitAssumed: !headerWeight && !rows.every((r) => r.weightUnit !== null || r.weight === null),
    weightIsTotal: fromTotal ?? (totalHint && !perUnitHint),
    weightBasisAssumed: fromTotal === null && !perUnitHint && !totalHint && rows.some((r) => r.weight !== null && r.weightIsTotal === null && (r.quantity ?? 1) > 1),
    method,
    source,
    notes,
  };
}

/** Read cargo rows below a header (stops after 3 blank rows; remembers the totals row's weight). */
function readRows(t: Table, start: number, map: HeaderMap): { rows: RawCargo[]; totalWeight: number | null } {
  const rows: RawCargo[] = [];
  let blanks = 0;
  let totalWeight: number | null = null;
  const col = (cells: string[], f: Field) => (map.cols[f] !== undefined ? (cells[map.cols[f]!] ?? "") : "");
  const weightField: Field = map.cols.weight !== undefined ? "weight" : map.cols.totalWeight !== undefined ? "totalWeight" : "netWeight";
  const unlabelled: number[] = [];
  // Lines with a description and a quantity but no package or size: the contents of the package above.
  let contents = 0;
  const flags: { r: RawCargo; unit: string; packed: boolean }[] = [];
  for (const cells of t.rows.slice(start)) {
    if (!cells.some((c) => c && c.trim())) {
      if (rows.length && ++blanks >= 3) break;
      continue;
    }
    blanks = 0;
    const first = cells.find((c) => c && c.trim()) ?? "";
    if (TOTAL_ROW.test(first) || TOTAL_ROW.test(col(cells, "name"))) {
      totalWeight ??= parseNum(col(cells, weightField));
      continue;
    }
    const r = rowFromCells(cells, map);
    if (r) {
      rows.push(r);
      flags.push({ r, unit: col(cells, "dimUnitCol"), packed: Boolean(col(cells, "category").trim()) });
    } else if (map.hasDims && col(cells, "name").trim() && parseNum(col(cells, "qty")) !== null && !col(cells, "category").trim()) contents++;
    else if (!col(cells, "name").trim()) {
      // An unlabelled row of totals ("11 | 4975.00 | 5214.00 | 9.31") — kept to check the weights against.
      const w = parseNum(col(cells, weightField));
      if (w !== null) unlabelled.push(w);
    }
  }
  // An unlabelled last line that adds up the others is a totals row, not cargo.
  if (rows.length >= 3) {
    const last = rows[rows.length - 1]!;
    const others = rows.slice(0, -1);
    const sum = (f: "quantity" | "weight") => others.reduce((s, r) => s + (r[f] ?? 0), 0);
    const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.5, b * 0.005);
    const unnamed = !last.name || /^[\d.,\s]+$/.test(last.name);
    const qtySum = last.quantity !== null && last.quantity > 1 && close(last.quantity, sum("quantity"));
    const wSum = last.weight !== null && close(last.weight, sum("weight"));
    if ((unnamed && (qtySum || wSum)) || (qtySum && wSum)) {
      rows.pop();
      totalWeight ??= last.weight;
    }
  }
  if (totalWeight === null && rows.length >= 2) {
    const total = rows.reduce((s, r) => s + (r.weight ?? 0), 0);
    totalWeight = unlabelled.find((w) => Math.abs(w - total) <= Math.max(1, total * 0.005)) ?? null;
  }
  // "Qty (NOS) 21 · PC · Wooden Pallet · 615 x 170 x 84" is 21 pieces on ONE pallet, not 21 pallets: the quantity
  // is an item count when its heading or unit says so (NOS, EA, sets, lots — or pieces, when other lines are just the
  // contents of a package), the quantity heading isn't a package count, and the line names its own package.
  const qtyLabel = map.labels.qty ?? "";
  const packageCount = /\b(packages?|pkgs?|cartons?|ctns?|boxes|pallets?|crates?|cases|bundles?|bags?|drums?|skids?)\b/i.test(qtyLabel);
  const strict = /\b(nos|ea|each|sets?|lots?)\b/i;
  const loose = /\b(pcs?|pieces?|units?|nos?)\b/i;
  if (!packageCount)
    for (const { r, unit, packed } of flags) {
      const sized = r.length !== null && r.width !== null && r.height !== null;
      const items = strict.test(qtyLabel) || strict.test(unit) || (contents > 0 && loose.test(`${qtyLabel} ${unit}`));
      if (sized && items && (packed || contents > 0) && (r.quantity ?? 1) > 1) r.qtyIsItems = true;
    }
  return { rows, totalWeight };
}

function tableNotes(map: HeaderMap): string[] {
  const c = map.cols;
  const notes: string[] = [];
  if (c.qty === undefined) notes.push("No quantity column was found, so each line is set to 1 unit.");
  if (c.weight === undefined && c.totalWeight === undefined && c.netWeight !== undefined) notes.push("Only a net weight column was found; it was used as the weight. Gross weight is usually better for loading.");
  if (c.weight === undefined && c.totalWeight === undefined && c.netWeight === undefined) notes.push("No weight column was found — enter the weights before planning.");
  return notes;
}

function tableDraft(t: Table, map: HeaderMap, rows: RawCargo[], totalWeight: number | null, docText: string, source: string, notes: string[]) {
  const L = map.labels;
  return finishDraft(
    rows,
    {
      dimText: [L.dims, L.length, L.width, L.height].filter(Boolean).join(" "),
      weightText: [L.weight, L.totalWeight, L.netWeight].filter(Boolean).join(" "),
      weightLabel: L.weight ?? L.totalWeight ?? L.netWeight ?? "",
      docText,
      hasTotalOnly: map.cols.weight === undefined && map.cols.totalWeight !== undefined,
      totalWeight,
    },
    "table",
    source,
    [...notes, ...tableNotes(map)],
  );
}

/** Find the best cargo table among several (sheets, Word tables, PDF) and read its rows. */
/** A table written the other way round ("Length (cm) | 150 | 90" …), turned so each package is a row — or null. */
function transposed(t: Table): Table | null {
  const labels = t.rows.map((r) => classifyHeader((r.find((c) => c && c.trim()) ?? "").trim())).filter((f): f is Field => f !== null);
  if (new Set(labels).size < 3 || !labels.some((f) => f === "dims" || f === "length" || f === "width" || f === "height")) return null;
  const width = Math.max(0, ...t.rows.map((r) => r.length));
  if (width < 2) return null;
  return { name: `${t.name} (fields down the first column)`, rows: Array.from({ length: width }, (_, j) => t.rows.map((r) => r[j] ?? "")) };
}

export function draftFromTables(tables: Table[], docText = ""): ImportDraft | null {
  let best: { t: Table; h: NonNullable<ReturnType<typeof findHeader>>; rows: RawCargo[]; totalWeight: number | null; score: number } | null = null;
  for (const t of tables.flatMap((x) => [x, transposed(x)].filter((y): y is Table => y !== null))) {
    const h = findHeader(t.rows);
    if (!h) continue;
    const { rows, totalWeight } = readRows(t, h.index + h.span, h.map);
    const score = rows.length * 10 + h.map.score * 100;
    if (rows.length && (!best || score > best.score)) best = { t, h, rows, totalWeight, score };
  }
  if (!best) return null;
  const { t, h, rows, totalWeight } = best;
  const notes: string[] = [];
  const usable = tables.filter((x) => findHeader(x.rows)).length;
  if (usable > 1) notes.push(`Found ${usable} tables with cargo columns; used the one with the most cargo lines (${t.name}).`);
  return tableDraft(t, h.map, rows, totalWeight, docText, t.name === "PDF" ? "table in the PDF" : `${t.name}, header on row ${h.index + h.span}`, notes);
}

/** First guess at what each column of a header row holds (for matching columns by hand). */
export function guessMapping(t: Table, headerRow: number): (Field | null)[] {
  const map = mapHeader(t.rows[headerRow] ?? []);
  const width = Math.max(0, ...t.rows.slice(headerRow, headerRow + 30).map((r) => r.length));
  const out: (Field | null)[] = Array.from({ length: width }, () => null);
  for (const [f, i] of Object.entries(map.cols)) if (i !== undefined && i < width && !(f === "length" && map.cols.dims === i)) out[i] = f as Field;
  return out;
}

/**
 * Guess every column from its header and, where the header says nothing we
 * know, from its contents: cells like "120 x 80 x 100" are sizes, cells with
 * "kg" are weights, mostly-text cells are the description, and of the plain
 * number columns the smaller whole numbers are the quantity and the larger
 * numbers the weight.
 */
export function inferMapping(t: Table, headerRow: number): (Field | null)[] {
  const data = t.rows.slice(headerRow + 1).filter((r) => r.some(Boolean)).slice(0, 40);
  const width = Math.max(0, ...t.rows.slice(Math.max(0, headerRow), headerRow + 41).map((r) => r.length));
  const mapping = headerRow >= 0 ? guessMapping(t, headerRow) : [];
  while (mapping.length < width) mapping.push(null);
  const has = (f: Field) => mapping.includes(f);
  const stats = Array.from({ length: width }, (_, c) => {
    const vals = data.map((r) => (r[c] ?? "").trim()).filter(Boolean);
    const n = vals.length || 1;
    const nums = vals.map((v) => (/^[\d\s.,]+\s*(kgs?|lbs?|t|tons?|pcs|nos|units?)?\.?$/i.test(v) ? parseNum(v) : null)).filter((x): x is number => x !== null);
    return {
      c,
      filled: vals.length,
      dims: vals.filter((v) => parseDims(v)).length / n,
      weighty: vals.filter((v) => /\d\s*(kgs?|lbs?|tons?|tonnes?|t)\b/i.test(v)).length / n,
      numeric: nums.length / n,
      ints: nums.filter((x) => Number.isInteger(x)).length / n,
      median: nums.sort((a, b) => a - b)[Math.floor(nums.length / 2)] ?? 0,
      text: vals.filter((v) => /[a-z]{2}/i.test(v) && !parseDims(v)).length / n,
      avgLen: vals.reduce((s, v) => s + v.length, 0) / n,
    };
  });
  const free = () => stats.filter((s) => !mapping[s.c] && s.filled >= Math.max(1, data.length * 0.5));
  for (const s of free()) if (!has("dims") && !has("length") && s.dims >= 0.6) mapping[s.c] = "dims";
  for (const s of free()) if (!has("weight") && !has("totalWeight") && s.weighty >= 0.6) mapping[s.c] = "weight";
  const text = free().filter((s) => s.text >= 0.6).sort((a, b) => b.avgLen - a.avgLen)[0];
  if (text && !has("name")) mapping[text.c] = "name";
  const numbers = free().filter((s) => s.numeric >= 0.8);
  const qty = numbers.filter((s) => s.ints >= 0.9).sort((a, b) => a.median - b.median)[0];
  if (qty && !has("qty")) mapping[qty.c] = "qty";
  const weight = free().filter((s) => s.numeric >= 0.8).sort((a, b) => b.median - a.median)[0];
  if (weight && !has("weight") && !has("totalWeight") && !has("netWeight")) mapping[weight.c] = "weight";
  return mapping;
}

/** The first row that looks like a header (mostly words, followed by data), or -1 when the table has no header. */
function headerLikeRow(t: Table): number {
  for (let i = 0; i < Math.min(t.rows.length - 1, 15); i++) {
    const cells = (t.rows[i] ?? []).filter((c) => c && c.trim());
    if (cells.length < 2) continue;
    const words = cells.filter((c) => /[a-z]/i.test(c) && parseNum(c) === null).length;
    if (words >= cells.length * 0.75) return i;
    return -1; // the first full row is data: no header
  }
  return -1;
}

/** Tables whose headers weren't recognised: read them with columns guessed from their contents. */
export function draftFromContent(tables: Table[], docText = ""): ImportDraft | null {
  let best: ImportDraft | null = null;
  for (const t of tables) {
    if (t.rows.filter((r) => r.filter(Boolean).length >= 2).length < 2) continue;
    const hr = headerLikeRow(t);
    const mapping = inferMapping(t, hr);
    const ok = mapping.includes("dims") || mapping.includes("length") || (mapping.includes("weight") && (mapping.includes("qty") || mapping.includes("name")));
    if (!ok) continue;
    const d = draftWithMapping(t, hr, mapping, docText);
    if (d && (!best || d.rows.length > best.rows.length)) {
      d.source = `${t.name}, columns guessed from their contents`;
      d.notes.unshift("The column headings weren't recognised, so each column was guessed from what's in it. Check the values — or use “Match the columns” to set them yourself.");
      if (d.rows.some((r) => r.weight !== null && r.weightUnit === null)) d.weightUnitAssumed = true;
      best = d;
    }
  }
  return best;
}

/** Read a table with columns the visitor matched by hand (for layouts nothing else recognises). */
export function draftWithMapping(t: Table, headerRow: number, mapping: (Field | null)[], docText = ""): ImportDraft | null {
  const header = t.rows[headerRow] ?? [];
  const cols: HeaderMap["cols"] = {};
  const labels: HeaderMap["labels"] = {};
  mapping.forEach((f, i) => {
    if (f && cols[f] === undefined) {
      cols[f] = i;
      labels[f] = header[i] || MAPPABLE.find((m) => m.field === f)?.label || f;
    }
  });
  if (cols.dims !== undefined && cols.length === undefined && (cols.width !== undefined || cols.height !== undefined)) cols.length = cols.dims;
  const map: HeaderMap = { cols, labels, score: 1, hasDims: cols.dims !== undefined || (cols.length !== undefined && cols.width !== undefined) };
  const { rows, totalWeight } = readRows(t, headerRow + 1, map);
  if (!rows.length) return null;
  return tableDraft(t, map, rows, totalWeight, docText, `${t.name}, columns matched by you`, []);
}

/**
 * Form-style documents (booking requests, quotes, item specs):
 * "Description: Pump spares / Length: 120 cm / Width: 80 cm / Height: 100 cm /
 * Weight: 350 kg / Quantity: 3". A repeated field starts the next item.
 */
export function draftFromKeyValues(text: string): ImportDraft | null {
  const KV = /^\s*[-•*]?\s*([A-Za-z][A-Za-z0-9 .&/()#'_-]{0,40}?)\s*[:=]\s*(.+?)\s*$/;
  const STARTS: Field[] = ["name", "dims", "length", "qty"];
  const blocks: { f: Field; label: string; value: string }[][] = [];
  let cur: { f: Field; label: string; value: string }[] = [];
  // "Dimensions:" with its value on the next line → "Dimensions: 120 x 80 x 100 cm".
  const lines = text.split(/\r?\n/).reduce<string[]>((out, line) => {
    const prev = out[out.length - 1];
    if (prev !== undefined && /^\s*[A-Za-z][^:=]{0,40}[:=]\s*$/.test(prev) && line.trim() && !/[:=]/.test(line)) out[out.length - 1] = `${prev.trim()} ${line.trim()}`;
    else out.push(line);
    return out;
  }, []);
  for (const line of lines) {
    for (const part of line.split(/[;|\t]|,(?=\s*[A-Za-z][A-Za-z .]{0,25}[:=])/)) {
      const m = part.match(KV);
      if (!m) continue;
      const f = classifyHeader(m[1]!);
      if (!f || f === "cbm") continue;
      if (cur.some((e) => e.f === f) && STARTS.includes(f)) {
        blocks.push(cur);
        cur = [];
      }
      if (!cur.some((e) => e.f === f)) cur.push({ f, label: m[1]!, value: m[2]! });
    }
  }
  blocks.push(cur);
  const rows: RawCargo[] = [];
  for (const b of blocks) {
    if (b.length < 2) continue;
    const cols: HeaderMap["cols"] = {};
    const labels: HeaderMap["labels"] = {};
    b.forEach((e, i) => {
      cols[e.f] = i;
      labels[e.f] = e.label;
    });
    if (cols.dims !== undefined && cols.length === undefined && (cols.width !== undefined || cols.height !== undefined)) cols.length = cols.dims;
    const map: HeaderMap = { cols, labels, score: 1, hasDims: cols.dims !== undefined || (cols.length !== undefined && cols.width !== undefined) };
    const r = rowFromCells(
      b.map((e) => e.value),
      map,
    );
    if (!r) continue;
    r.dimUnit ??= detectDimUnit([labels.dims, labels.length, labels.width, labels.height].filter(Boolean).join(" "));
    r.weightUnit ??= detectWeightUnit([labels.weight, labels.totalWeight, labels.netWeight].filter(Boolean).join(" "));
    const wv = b.find((e) => e.f === "weight" || e.f === "totalWeight" || e.f === "netWeight")?.value ?? "";
    if (r.weightIsTotal === null) r.weightIsTotal = PER_UNIT.test(wv) ? false : /\b(total|ttl)\b/i.test(wv) ? true : null;
    rows.push(r);
  }
  if (!rows.length) return null;
  return finishDraft(rows, { dimText: "", weightText: "", weightLabel: "", docText: text, hasTotalOnly: false }, "text", "labelled fields (Length:, Weight:…)", []);
}

/** Fallback for documents without a table: lines like "Machine 420 x 275 x 255 cm, 9,500 kg, 1 pc". */
export function draftFromText(text: string): ImportDraft | null {
  const rows: RawCargo[] = [];
  for (const line of text.split(/\r?\n/)) {
    const d = parseDims(line);
    if (!d) continue;
    if (TOTAL_ROW.test(line)) continue;
    const at = line.search(/\d+(?:[.,]\d+)?\s*(?:mm|cms?|m|in|"|ft)?\s*[LWB]?\s*(?:[x×X*✕]|by)|\bL(?:ength)?\.?\s*[:=]?\s*\d/i);
    const before = line.slice(0, Math.max(0, at)).replace(/^[\s\-•*\d.)]+/, "").replace(/[:,;|–-]+\s*$/, "").trim();
    const w = line.match(/(\d[\d.,]*)\s*(kgs?|kilograms?|lbs?|pounds?|tonnes?|tons?)\b/i);
    const q =
      line.match(/(\d[\d,]*)\s*(?:x\s*)?(pcs|pieces?|pkgs?|packages?|cartons?|ctns?|units?|nos|boxe?s?|pallets?|crates?|cases?|bags?|drums?|rolls?|bundles?)\b/i) ??
      line.match(/\b(?:qty|quantity)\s*[:=]?\s*(\d[\d,]*)/i) ??
      line.match(/(?:^|[\s:,(])(\d{1,5})\s*@\s*\d/);
    const h = handlingFromText(line);
    rows.push({
      name: before.slice(0, 60),
      length: d.l,
      width: d.w,
      height: d.h,
      dimUnit: d.unit,
      weight: w ? parseNum(w[1]) : null,
      weightUnit: w ? detectWeightUnit(w[2]!) : null,
      weightIsTotal: w ? (/\b(total|ttl|gross total)\b/i.test(line) && !PER_UNIT.test(line) ? true : PER_UNIT.test(line) ? false : null) : null,
      quantity: q ? parseNum(q[1]) : null,
      category: categoryOf(line),
      stackable: h.stackable ?? null,
      maxLayers: h.maxLayers ?? null,
      rotate: h.rotate ?? null,
    });
  }
  if (!rows.length) return null;
  return finishDraft(rows, { dimText: "", weightText: "", weightLabel: "", docText: text, hasTotalOnly: false }, "text", "lines of text with dimensions", ["No cargo table was found, so lines containing dimensions were read instead. Please check each value."]);
}

/** The most complete reading of a document: its best table, labelled fields, or lines of text. */
export function bestDraft(tables: Table[], text: string): ImportDraft | null {
  const score = (d: ImportDraft) => d.rows.reduce((s, r) => s + (r.length !== null && r.width !== null && r.height !== null ? 10 : 0) + (r.weight !== null ? 3 : 0) + (r.quantity !== null ? 1 : 0) + 1, 0);
  const fromTables = draftFromTables(tables, text) ?? draftFromContent(tables, text);
  const candidates = [fromTables, draftFromKeyValues(text), draftFromText(text)].filter((d): d is ImportDraft => d !== null);
  // Ties go to the earlier (more structured) reading.
  return candidates.map((d, i) => ({ d, s: score(d) * 10 - i })).sort((a, b) => b.s - a.s)[0]?.d ?? null;
}

// ── Draft → cargo items ──────────────────────────────────────────────────────

const round = (v: number, step: number) => Math.round(v / step) * step;

/** Convert a draft to cargo rows in cm and kg (merging identical lines, respecting the app limits). */
export function toCargoItems(draft: ImportDraft, settings: ImportSettings = draft): { items: CargoItem[]; warnings: string[] } {
  const warnings: string[] = [];
  const merged = new Map<string, CargoItem>();
  let missingSize = 0;
  let missingWeight = 0;
  const packedLines: string[] = [];
  const fill = settings.fillSize && [settings.fillSize.l, settings.fillSize.w, settings.fillSize.h].every((v) => Number.isFinite(v) && v > 0) ? settings.fillSize : null;
  draft.rows.forEach((r, i) => {
    const sizeless = r.length === null && r.width === null && r.height === null;
    if (sizeless && fill) r = { ...r, length: fill.l, width: fill.w, height: fill.h, dimUnit: null };
    const o = settings.override ?? {};
    const f = DIM_TO_CM[(o.dim ? null : r.dimUnit) ?? settings.dimUnit];
    const cm = (v: number | null) => (v === null ? NaN : Number(round(v * f, 0.1).toFixed(1)));
    let qty = Math.max(1, Math.round(r.quantity ?? 1));
    const isTotal = (o.basis ? null : r.weightIsTotal) ?? settings.weightIsTotal;
    const wf = WEIGHT_TO_KG[(o.weight ? null : r.weightUnit) ?? settings.weightUnit];
    let weight = r.weight === null ? NaN : Number(round((isTotal ? r.weight / qty : r.weight) * wf, 0.01).toFixed(2));
    // An item count packed in one package: one package of the whole line's weight — unless that package would be
    // denser than anything that ships in a box (then the quantity really is a package count).
    if (r.qtyIsItems && qty > 1 && r.weight !== null && !sizeless) {
      const lineKg = (isTotal ? r.weight : r.weight * qty) * wf;
      const m3 = (cm(r.length) * cm(r.width) * cm(r.height)) / 1e6;
      if (m3 > 0 && lineKg / m3 <= 2500) {
        packedLines.push(`${r.name || `Item ${i + 1}`} (${qty} items)`);
        qty = 1;
        weight = Number(round(lineKg, 0.01).toFixed(2));
      }
    }
    const category = r.category ?? "general";
    const base = blankCargo(category);
    const stackable = r.stackable ?? false;
    const item: CargoItem = {
      ...base,
      id: newCargoId(),
      name: (r.ref ? `${r.ref} ${r.name || `Item ${i + 1}`}` : r.name || `Item ${i + 1}`).replace(/\s+/g, " ").trim().slice(0, 40),
      length: cm(r.length),
      width: cm(r.width),
      height: cm(r.height),
      weight,
      quantity: qty,
      stackable,
      maxLayers: stackable && r.maxLayers && r.maxLayers > 1 ? Math.min(LIMITS.maxLayers, Math.round(r.maxLayers)) : base.maxLayers,
      rotate: r.rotate ?? base.rotate,
      maxTopLoad: r.maxTopLoad && r.maxTopLoad > 0 ? Number(round(r.maxTopLoad * wf, 0.1).toFixed(1)) : base.maxTopLoad,
    };
    if ([item.length, item.width, item.height].some((v) => !Number.isFinite(v))) missingSize++;
    if (!Number.isFinite(item.weight)) missingWeight++;
    // Identical packages are combined even when the document numbers them separately (boxes 6, 7 and 8).
    const baseName = (r.name || `Item ${i + 1}`).replace(/\s+/g, " ").trim();
    const key = [baseName.toLowerCase(), item.length, item.width, item.height, item.weight, item.category, item.stackable, item.maxLayers, item.rotate, item.maxTopLoad].join("|");
    const same = merged.get(key);
    if (same && Number.isFinite(item.length)) {
      same.quantity += item.quantity;
      if (same.name !== baseName.slice(0, 40)) same.name = baseName.slice(0, 40);
    } else merged.set(key + (same ? `#${i}` : ""), item);
  });
  let items = [...merged.values()];
  if (packedLines.length)
    warnings.push(
      `${packedLines.length === 1 ? "This line counts items" : `${packedLines.length} lines count items`} packed in one package, so ${packedLines.length === 1 ? "it was" : "each was"} read as one package of the line's weight: ${packedLines.slice(0, 3).join(", ")}${packedLines.length > 3 ? "…" : ""}.`,
    );
  if (items.length < draft.rows.length) warnings.push(`${draft.rows.length - items.length} identical line${draft.rows.length - items.length === 1 ? " was" : "s were"} combined.`);
  if (items.length > LIMITS.maxCargoTypes) {
    warnings.push(`Only the first ${LIMITS.maxCargoTypes} of ${items.length} cargo types were kept (the planner's limit).`);
    items = items.slice(0, LIMITS.maxCargoTypes);
  }
  for (const it of items)
    if (it.quantity > LIMITS.maxQuantity) {
      warnings.push(`${it.name}: quantity reduced to ${LIMITS.maxQuantity.toLocaleString("en-IN")} (the per-line limit).`);
      it.quantity = LIMITS.maxQuantity;
    }
  const lines = (n: number) => `${n} line${n === 1 ? "" : "s"}`;
  if (missingSize) warnings.push(`${lines(missingSize)} still ${missingSize === 1 ? "has" : "have"} no size — enter the package size above, or fill ${missingSize === 1 ? "it" : "them"} in after adding.`);
  if (missingWeight) warnings.push(`${lines(missingWeight)} ${missingWeight === 1 ? "has" : "have"} no weight — fill ${missingWeight === 1 ? "it" : "them"} in after adding.`);
  const tooBig = items.filter((it) => [it.length, it.width, it.height].some((v) => v > LIMITS.maxDimension));
  if (tooBig.length) warnings.push(`Some sizes are over ${LIMITS.maxDimension.toLocaleString("en-IN")} cm — check the dimension unit.`);
  return { items, warnings };
}
