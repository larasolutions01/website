# LARA ContainerIQ — free container loading planner

**Smarter Loading. Better Utilization.**

LARA ContainerIQ is a free logistics tool in the LARA AI Lab, at
**`/ai-lab/container-iq`** (`https://www.larasolutions.co.in/ai-lab/container-iq`), inside the **AI Lab window** (its own frame, opened in a new tab from the website header's **AI Lab** button; the old `/ai-tools…` addresses redirect there).
It brings three modules together in one page:

1. **Cargo fit & CBM calculator**
2. **Visual container loading planner** (interactive 3D view, plus a to-scale 2D top view) for standard dry, High Cube, **Open Top** and **Flat Rack** containers, including out-of-gauge cargo
3. **Weight distribution assistant**
4. **Container mix advisor** — the most cost-effective mix of containers for a whole shipment

- **One free AI Lab account, and no AI in the calculations.** The page is public; the tool unlocks after signing up for the AI Lab (see [LARA-AI.md](LARA-AI.md)). Every calculation, including the container mix advisor, is deterministic and runs in the visitor's browser. The only server calls are two AI steps: reading a document with AI **automatically when the browser can't find the package sizes** (the visitor can switch this off next to the upload box; also on the "Read it with AI" button), and "Explain with AI" in the container advisor (on click). Both below.
- **Private:** cargo details stay in memory on the page. Nothing is uploaded or stored.
- **No extra settings for the planner itself.** The two optional AI steps use the site's `GEMINI_API_KEY`, with per-visitor daily limits `CONTAINER_IQ_AI_DAILY_PER_IP` (default 8) and `CONTAINER_IQ_ADVISE_DAILY_PER_IP` (default 15).

## How visitors reach it

| Place | Link |
|---|---|
| Header → **AI Lab** button (opens the AI Lab window in a new tab) → ContainerIQ tab | `/ai-lab/container-iq` |
| AI Lab page (`/ai-lab`) → featured card → **Launch ContainerIQ** | same |
| Footer → LARA ContainerIQ | same |
| Sitemap, `llms.txt` | same |

## The flow (as little typing as possible)

1. **Step 1 — Upload your packing list.** A large drop zone takes any document (below). When every line it reads has a size and a weight, the lines go straight into the cargo list and the containers are planned — no confirmation click. A green summary card shows what was read, with the units (sizes, weight, per unit or line total) still changeable; changing them updates the cargo and the plan. If something is missing (for example package sizes, or a weight), the review card asks for just that, and **Use these lines and plan my containers** does both in one click. No document? **Enter the cargo by hand** or **try an example shipment** (which also plans straight away).
2. **Step 2 — Check your cargo.** The editable cargo list. Edits re-plan by themselves about a second after typing stops, once every line is valid; until then a notice says the plan will update, with **Update now** (which shows any field errors).
3. **Step 3 — The best containers for your cargo.** The container mix advisor (below) chooses the containers — there's no container step to fill in. Settings (types, maximum weight, rates) also apply automatically.

There is no single-container mode any more: the container choice is part of the plan. To plan one type only, untick the others in the settings (for example only 40 ft HC). The old container picker (`ContainerPanel.tsx`) is no longer used on the page.

## Calculations (all deterministic)

| Output | Formula / rule |
|---|---|
| CBM per item | L × W × H (cm) ÷ 1,000,000 |
| Total cargo CBM | Σ (CBM per item × quantity) |
| Total cargo weight | Σ (weight per item × quantity) |
| Theoretical utilization | total cargo CBM ÷ container internal CBM × 100 (can exceed 100%) |
| Actual loaded utilization | CBM of **placed** units ÷ internal CBM × 100 |
| Remaining volume (estimate) | internal CBM − placed CBM |
| Centre of mass | Σ(weight × centre) ÷ Σ(weight), along the length, across the width and in height |
| Zone weight | Length split into front / middle / rear thirds. A stack spanning two zones is shared in proportion to its length in each (uniform density). |
| Left / right | The same proportional split across the centreline ("left" is seen from the doors) |

**Fitting statuses:**
- **Fits in preliminary loading plan:** every unit was placed.
- **Partially fits:** some units were placed.
- **Does not fit under current constraints:** nothing was placed, because the cargo is too big, can't pass the doors, or is over the payload.
- **No feasible arrangement found by current algorithm:** nothing was placed even though individual units would fit.

## The loading algorithm (`src/lib/container-iq/packing.ts`)

- **Units and axes.** Geometry is in whole millimetres, so exact fits work without rounding error. The x axis runs from the front wall to the doors, y from the right wall to the left wall (seen from the doors), and z from the floor up.
- **Orientation.** Cargo stays upright and is only turned 90° on the floor when "Allow horizontal rotation" is on.
- **Loading openings (by container type).**
  - **Standard dry:** a unit must fit through the door — height within the door height, width across the container within the door width.
  - **Open Top:** a unit goes in through the doors (header swung out and roof bows off, so the door height doesn't limit it) **or** is lowered by crane through the roof opening as placed. If it fits neither, it's reported as "too big for the door and the roof opening".
  - **Flat Rack:** loaded from the sides or above, so there's no opening limit.
- **Out of gauge (Open Top and Flat Rack, only when the visitor allows it).**
  - **Over-height:** a single unit may be taller than the walls (Open Top) or end walls (Flat Rack), up to the visitor's height limit. Stacks never rise above the walls.
  - **Over-width (Flat Rack):** a unit wider than the deck is centred across it with equal overhang on both sides, up to the visitor's overhang limit, and occupies the full deck width along its length. Its `y` is negative (it overhangs the right-hand deck edge).
  - Over-length cargo (end walls folded down) isn't planned.
- **Stacking** is off by default. When allowed for a cargo type, a stack holds only identical units of that type, resting exactly on each other, so there are no overhangs, no floating cargo and no mixing of cargo types.
  - Stack height is limited by **max layers**, the **internal height** and the **max top load**: (n − 1) × unit weight must not exceed the top load.
  - Pallets default to non-stackable.
- **Floor placement.** Each stack is a rectangle placed on the floor with a **MaxRects** heuristic: free-space rectangles are split and pruned after every placement, so nothing overlaps or leaves the container.
- **Payload.** Units are never placed beyond the maximum payload. Leftovers are reported as "over payload".
- **Four strategies** are tried, each with a different order and placement rule:
  - largest footprint first, filled from the front wall
  - longest side first, best short-side fit
  - grouped by cargo type
  - tallest stacks first, best area fit
- **Choosing the best one.** The plan kept is the one with the most placed volume, then the most placed units, then the shortest used length (cargo kept toward the front, clear space at the doors).

The algorithm returns **placement records** (x, y, z, size, orientation, layer, load order, weight) for every unit. The 3D view, the top view, the tables, the CSV and the PDF all use those same records.

## The 3D view (`src/components/container-iq/LoadView3D.tsx`, `src/lib/container-iq/scene3d.ts`)

The plan opens in **3D** by default. A **3D view | Top view (2D)** switch sits above it; the top view is the numbered, to-scale plan.

- **Drawn from the records.** Each placed unit is one box at its exact position and size. A gap of up to 16 mm is left between neighbours so they read separately. The container shows its walls, the front wall, the open doors and a 1 m floor grid for scale.
- **Camera.**
  - Drag to rotate. Right-drag, or two fingers, to pan.
  - Zoom with **Ctrl/⌘ + scroll**, a trackpad pinch, a touch pinch or the +/− buttons. Plain scrolling still scrolls the page, unless the viewer has been clicked first.
  - Preset angles: **3D**, **Top**, **Side** and **Doors**. Each one is fitted so the whole container is in shot.
  - On phones, a vertical swipe scrolls the page and a sideways swipe rotates.
  - Keyboard: arrow keys rotate, + and − zoom.
- **Inspect.** Hovering or tapping a box shows the cargo, the stack, the layer, the position (x, y and height), the size, the weight and the load order. Clicking selects the whole stack, draws an outline and fills the Cargo layout tab.
- **Layers and filters.** "Up to layer N" cuts the load away above that layer. The cargo chips hide cargo types. Anything hidden stays as a faint ghost, so the context isn't lost.
- **Loading order.** Each new plan animates its boxes in, in load order, with a counter. **Replay loading** plays it again. The animation is skipped if the visitor prefers reduced motion.
- **Weight view.** The Weight distribution tab adds the thirds, each zone's share and the centre of mass (a marker on a vertical stem) to the 3D scene.
- **Performance.** three.js loads only once a plan is shown. All boxes are drawn in one instanced draw call, and the scene redraws only when something changes. Without WebGL, the tool falls back to the top view and says so.

## Packing-list upload (`src/lib/container-iq/import/*`, `src/components/container-iq/CargoImport.tsx`, `ColumnMapper.tsx`)

Step 1 is **"Upload a document"** (or drag a file onto the drop zone). It fills in the cargo from whatever the visitor has; complete lines are used straight away and the containers planned, incomplete ones are shown for review first (see *The flow*). Files can be up to 25 MB.

**Any file: the type is detected from its contents** (`sniff.ts`), so wrong or missing extensions don't matter.

| Kind | How it's read (in the browser) |
|---|---|
| PDF with text | pdf.js (`pdfjs-dist`, pinned, loaded only for PDFs). `pdf-layout.ts` rebuilds table rows from text positions. It handles headers split over up to 5 lines, and items that span several lines (each is named after its item title, skipping sub-items such as "a) …"). **Group headings** such as "Dimensions / Weight (Each)" over "L | W | H | Nt. Wt | Gr. Wt" are recognised, so the sub-columns keep their own places and an HSN code or quantity is never read as a size. An unlabelled totals row is used to check whether weights are per package or per line. |
| Excel `.xlsx` / `.xlsm` | Own reader (fflate + XML) |
| Old Excel `.xls`, `.xlsb`, OpenDocument `.ods`, Apple Numbers, Excel 2003 XML | SheetJS 0.20.3. It's installed from SheetJS's official CDN tarball, because the npm copy is outdated and has known security issues (`legacy.ts`). |
| Word `.docx`, OpenDocument `.odt` / `.odp`, PowerPoint `.pptx` | One XML document reader (tables, nested tables, paragraphs) |
| Old Word `.doc` | Text from the Word 97+ piece table inside the OLE container. Cell marks are rebuilt into table rows (`legacy.ts`). |
| RTF | Own parser (`\cell` / `\row` tables, Unicode, skipped destinations) |
| Web pages / HTML, including "Excel" files that are really HTML | Own tokenizer (tables with colspans, text) |
| CSV / TSV / TXT | Delimiter detected; quoted fields. BOM and encoding aware (UTF-8, UTF-16, Windows-1252). |
| JSON | The largest array of objects becomes a table |
| E-mail `.eml` | MIME parts: text, HTML, base64 / quoted-printable, encoded filenames (`email.ts`). Attachments are read in turn. |
| Outlook `.msg` | Subject, body and attachments from the OLE container. Attachments are read in turn. |
| ZIP | Each file inside is read (up to 15, two levels deep) |
| Photos (JPG, PNG, WebP, HEIC…) and scanned PDFs | There's no text to read, so they go to AI reading, on the visitor's click only. Photos are shrunk to a 2,000 px JPEG first. |
| Pages / Keynote, legacy `.ppt` | A message asking for PDF or Word |

**What's read.** `extract.ts` picks the most complete of:
- the best table, found by recognising its headings
- a table whose columns are **guessed from their contents** when the headings aren't recognised, or when there's no header row:
  - cells like "120 x 80 x 100" are sizes
  - cells with "kg" are weights
  - text is the description
  - small whole numbers are the quantity, and larger numbers are the weight
- **form-style** documents ("Description: … / Length: 120 cm / Weight: … / Quantity: …"), one item per block
- loose lines of text that contain sizes

The fields it reads:
- description
- sizes, written as "120 x 80 x 100 cm", "L120 × W80 × H100", "120L x 80W x 100H", "L: 120 cm W: 80 cm H: 100 cm", or in separate L / W / H columns. A size inside the description also counts. Dates like 12/08/2026 are never read as sizes.
- unit columns (UOM, weight unit), plus units in headers or cells (mm / cm / m / in / ft, kg / lb / t). With none written, the unit is inferred and flagged.
- gross, per-unit, total and net weight. Weights are checked against the totals row, so the tool can tell per-unit weights from line totals.
- quantity. "Quantity Mt." and similar amounts by weight are ignored.
- package type, from a type column, a unit or quantity cell ("2 Pallets"), the description or the quantity heading
- stacking:
  - a stackable column (yes / no / a number)
  - max layers
  - top load
  - handling marks anywhere in the line ("Do not stack", "Stack max 3 high", "Max 2 tiers")
- rotation (a rotation column, or "Do not rotate")
- remarks columns

**Match the columns** (`ColumnMapper.tsx`). For any table, the visitor can choose the table and the header row (or say there's no header), and set what each column holds. It starts from the guesses above. This makes any table layout readable without AI. The option is offered when a file isn't understood, and as "Not right? Match the columns" in the review.

**Review card:**
- the lines, in cm and kg
- the dimension unit, weight unit and weight basis. Changing one applies it to every line, including lines whose units were read individually.
- one package size for lines without sizes, with quick picks for 120 × 80, 120 × 100 and 110 × 110 cm
- untick lines
- warnings

Then **Use / Add / Replace**.

**AI reading (opt-in, per document).** `POST /api/container-iq/extract` sends either the document text (up to 30,000 characters) or a photo or scanned PDF (up to 4 MB; PDF, JPG, PNG, WebP or HEIC, checked against the file's real signature) to Gemini.
- A schema returns each line with its own units, sizes only when stated, and stacking, max layers, top load and rotation when stated. Conversion to cm / kg happens in code.
- Limits: 3 per minute and 8 per day per visitor IP (`CONTAINER_IQ_AI_DAILY_PER_IP`), on top of the site-wide AI caps.
- Each reading is recorded as `container-iq-import` in the usage table, with no document content. The notice and the privacy policy (`/privacy#container-iq`) explain it.
- Gemini rejects a large `maxItems` on the item array as too complex, so the schema has none and the server cuts the list to 40 lines.

**AI check when sizes can't be found.** If the browser reading has no package sizes on some or all lines (or finds no lines: photos, scans, free text), the document goes to the AI reader automatically (`/api/container-iq/extract`, same limits: `CONTAINER_IQ_AI_DAILY_PER_IP`, default 15 a day, 5 a minute per visitor, plus the site-wide caps). The reading with more sized lines is kept; if the AI finds nothing more or can't run, the browser's reading stays (with a note). A switch under the drop zone, **Check with AI when sizes can't be found** (on by default, remembered in the browser), turns this off for confidential documents.

**Package sizes in any layout** (`extract.ts`). `tests/container-iq-layouts.test.ts` runs 49 different layouts end to end through the same reader — size formats (`120x80x100`, `120*80*100`, `L120 W80 H100`, `48" x 40" x 36"`, `1,20 x 0,80 x 1,00 m`, `1,200 x 1,000 x 1,100 mm`, `120/80/100 cm`, `Ø60 x 90 cm`, feet), headings ("Carton Meas.", "Pkg Size", "L*W*H", "W x D x H", "H x W x L", Width/Depth/Height, unit columns, Spanish/French/German/Italian/Portuguese), key-value forms (also with the value on the next line), repeated package blocks, free-text e-mails ("3 @ …", "CASE NO. 1 120X80X100 CMS G.W. 450 KGS"), transposed tables, HTML, multi-sheet workbooks, merged headings and JSON — and checks that dates, phone numbers, HS codes and product grades are never read as sizes. Real packing lists:
- a size heading spread over **three unlabelled columns** (a merged "Each Package Size in Meters L x W x H" over L | W | H), or three plain numbers in one size cell, read as L × W × H in the heading's unit;
- **"Total Gross Wt./Per Box"** is a per-box weight; a gross weight column beats a net one; "GROSS TOTAL" and section "TOTAL :(A)" rows are skipped;
- **item counts vs packages**: when the quantity is an item count (NOS / EA / SET / LOT — or pieces, when other lines are just the contents of a package) and the line names its own package and size, the line is **one package** of the line's gross weight (a note lists them). A density check (over 2,500 kg/m³ for one package) keeps a real package count as packages;
- identical packages numbered separately (boxes 6, 7, 8) are combined; the line number is kept in front of single lines;
- a document title above the table ("PACKING LIST") is never taken as a column heading;
- product sizes and grain ranges ("1/8\" (3 mm)", "Range (mm) 2-4mm") are never read as package sizes. A document without package sizes (for example an invoice) says so and asks for the packing list or one package size.
The planner takes up to 100 cargo types and single units up to 500 t (heavier than any container's payload is reported as needing break-bulk shipping).

## Container mix advisor (`src/lib/container-iq/advisor.ts`, `src/components/container-iq/FleetAdvisor.tsx`)

The advisor runs automatically after an upload or the example shipment (or on **Plan my containers** for cargo typed by hand) and works out which containers to book for the whole cargo list. It's deterministic and runs in the browser.

1. **Standard or special cargo.** Cargo that fits one of the ticked closed containers (20 ft, 40 ft, 40 ft HC — all ticked by default) is standard. Anything else goes into an **Open Top** (preferred, with over-height if needed) or a **Flat Rack** (overhang and/or over-height), with the out-of-gauge settings it needs, up to 600 cm tall and 150 cm overhang each side. Of the right kind, the type that carries the whole group most cheaply is used. Cargo that fits nothing (for example longer than a 40 ft flat rack) is listed as needing specialist shipping — never dropped silently. If an item would fit an unticked closed container, a note says so.
2. **One type at a time.** For each ticked type the packing engine fills containers one after another until everything is in. These always give an answer, and the first container's fill shows how much one container of that type can really take of this cargo.
3. **Mixes, cheapest first.** Every mix of the ticked types (up to the largest single-type count + 2, max 60 containers) that could plausibly hold the cargo — achievable fill ≥ 95% of the cargo volume, enough payload, and a container type for every item — is ranked:
   - **with the user's rates** (every ticked type has a rate): by total cost, then fewest containers, then TEU;
   - **without rates**: by TEU (20 ft = 1, 40 ft and 40 ft HC = 2), then fewest containers, then fewer high cubes. **No prices are ever invented.**
   Mixes are tried in that order by filling the biggest container first with the packing engine (results are memoised by prefix, so mixes share work). A mix counts only if every unit is placed and no container is empty. Supersets of a mix that fits, and the same mix with 40 ft swapped for high cubes, are skipped; when a high cube takes no more of the cargo than a 40 ft, high-cube swaps of mixes that failed are skipped too. The search stops after 8 mixes that fit, 2,000 tries or 2.5 seconds (then it says so and the single-type fills remain as a fallback).
4. **Options.** The cheapest mix is **recommended**. Up to two alternatives are added only when they offer something different: **fewest containers** (fewer bookings, trucks and handling charges), **one container type** (simpler to book and load), or another mix that isn't worse on both cost/TEU and container count.
5. **Plans.** Every container gets a full `planLoad` plan — 3D view, weight distribution, loading guide — exactly like a single-container plan. Each plan keeps the whole cargo list (quantity 0 for cargo that isn't in that container), so cargo numbers and colours are the same in every container; the UI and PDF hide the zero rows. One-click "try another container" suggestions are removed from advised plans.
6. **Explanations from the numbers.** The recommendation says how many units, m³ and kg it carries, its TEU and how full it is; what one container fewer would leave behind (from the same fill); and when weight rather than space decides. Alternatives are compared with the recommendation. Notes cover out-of-gauge bookings, an LCL quote when the last container is under 30% full, spare space in an open top or flat rack, missing rates and the weight limit.

**Settings** (the *Containers, weight limit and your rates* panel): the closed container types to use, an optional **maximum cargo weight per container** (road, rail or carrier limits — applied to every container, special ones included), and optional **freight rates per container** in a chosen currency (only used as entered).

**Explain with AI** (optional, `src/lib/container-iq/advise-ai.ts`, `src/app/api/container-iq/advise/route.ts`): sends a compact summary of the computed options — container mixes, per-container figures, reasons, notes, and cargo names, sizes and weights; never files — to Gemini, which returns a headline, 2–5 points and a tip. The prompt forbids inventing prices or figures and re-ranking the options. The server validates the summary with zod (max 3 options, 12 containers each, 20 cargo types, 40,000 characters), checks the origin and a honeypot, limits it to 4 a minute and `CONTAINER_IQ_ADVISE_DAILY_PER_IP` a day per visitor on top of the site-wide AI caps, and records only usage (`tool: "container-iq-advise"`).

## Open Top and Flat Rack (`src/lib/container-iq/guide.ts`)

Few tools explain how these two are loaded, so ContainerIQ shows it as well as calculating it.

- **Chosen automatically.** The container mix advisor puts cargo that doesn't fit a closed container into an Open Top (preferred) or a Flat Rack, with exactly the over-height and overhang it needs (planning limits 600 cm tall and 150 cm each side). Each container's plan shows what the type is and how it's loaded.
- **3D.**
  - **Open Top:** no roof, heavier top rails and the roof opening dashed.
  - **Flat Rack:** a steel deck with a timber floor, two end walls with corner posts, and no sides or roof. The labels read "FRONT END" and "REAR END", and the "Doors" camera button becomes "End".
  - **Out-of-gauge cargo:** the standard envelope is a dashed amber outline, and a chip on the view says how far the cargo sticks out.
- **Top view.** The Flat Rack deck is dashed, with end walls at both ends. Cargo that overhangs is outlined in amber-dashed lines and drawn beyond the deck. The Open Top's roof opening is dashed.
- **Results.**
  - An amber **Out of gauge** banner shows the height above the walls, the overhang each side, and how far past the standard 2.44 m width the cargo goes.
  - A **Loading guide** tab gives step-by-step loading for the type, how each cargo goes in, and the start of the load order.
  - The Cargo layout tab shows each type's loading route: doors, roof by crane, doors with the header swung out, or side/top.
- **Suggestions with one-click actions.**
  - Too tall for a dry box → **Try Open Top**, with over-height switched on if needed.
  - Too wide → **Try Flat Rack**, with the overhang set.
  - In an Open Top or Flat Rack → **Allow over-height / overhang / out-of-gauge**, set to exactly what the cargo needs.
  - Too long for a 20 ft → the 40 ft of the same type.
- **Sources.** Preset figures, loading methods and typical lashing-ring ratings come from the TIS container pages of the German insurers (tis-gdv.de). That covers roof bows also contributing to stability, flat-rack payload applying only when the load is spread evenly, and rings at about 1,000 kg on an Open Top and 2,000 / 4,000 kg on a 20 / 40 ft Flat Rack. The guide is general good practice, not a securing plan.

## Weight-distribution flags

These are **configurable planning indicators, not safety limits**. Visitors can change them in the Weight distribution tab.

| Indicator | Default |
|---|---|
| Share of placed weight in one third | > 50% |
| Left/right difference | > 20 percentage points |
| Load on a stack's footprint | > 3,000 kg/m² |
| Peak load per metre of length, vs the payload spread evenly (payload ÷ length) | > 100% |

**Load per metre of length.** At each point along the container, ContainerIQ adds up each covering stack's weight ÷ its length, and compares the peak with the payload spread evenly. A container's full payload only applies when the load is spread evenly. A higher local value points to a concentrated load that needs spreading (for example timber bedding) and a check of the equipment's limits. This matters most on flat racks.

ContainerIQ doesn't verify:
- axle loads
- floor ratings
- structural capacity
- dynamic stability
- cargo securing
- vessel stowage
- CTU Code compliance

The page, the results and the PDF all say so.

## Container presets (`src/lib/container-iq/containers.ts`)

Typical published reference values. **All are editable**, and there's a Custom option.

| Container | Internal L × W × H (cm) | Door W × H (cm) | Internal volume | Max payload |
|---|---|---|---|---|
| 20 ft Standard Dry | 589.8 × 235.2 × 239.3 | 234.0 × 228.0 | ≈ 33.2 m³ | 28,200 kg |
| 40 ft Standard Dry | 1203.2 × 235.2 × 239.3 | 234.0 × 228.0 | ≈ 67.7 m³ | 26,700 kg |
| 40 ft High Cube | 1203.2 × 235.2 × 269.8 | 234.0 × 258.5 | ≈ 76.4 m³ | 26,500 kg |
| 20 ft Open Top | 588.8 × 234.5 × 231.5 | 233.5 × 228.0 (roof opening 541.5 × 220.5) | ≈ 32.0 m³ | 28,230 kg |
| 40 ft Open Top | 1202.9 × 234.2 × 232.6 | 233.6 × 228.0 (roof opening 1154.4 × 223.0) | ≈ 65.5 m³ | 26,670 kg |
| 20 ft Flat Rack (collapsible end walls) | 567.5 between end walls × 242.8 deck × 227.0 end walls | — | — | 30,150 kg (spread evenly) |
| 40 ft Flat Rack (fixed end walls) | 1183.2 × 222.8 × 198.1 | — | — | 40,800 kg (spread evenly) |

Open Top and Flat Rack figures are one listed variant each from the TIS tables. The default out-of-gauge planning limits (290 cm tall, or 260 cm on the 40 ft Flat Rack; 20 cm overhang each side) are only starting points. What's accepted depends on the carrier, vessel and route.

Real containers vary by manufacturer, configuration, carrier and condition. The FAQ answers on the page are generated from this same table, so they stay consistent.

## Reports

- **Download Loading Report (PDF).** It's generated in the browser with jsPDF, loaded only when clicked, and comes out at roughly 150 KB. It includes:
  - LARA branding and the generation date
  - container specifications and the cargo summary
  - totals, placed vs unplaced, and utilization
  - a **3D view** of the plan, rendered in the browser from the same records (skipped if WebGL isn't available)
  - the container type and its out-of-gauge settings, plus an out-of-gauge table (height above the walls, overhang, width beyond 2.44 m)
  - the to-scale top-view diagram with legend and centre of mass
  - a "How to load this container / open top / flat rack" section with the step-by-step guide and each cargo type's loading route
  - weight distribution
  - stack coordinates and loading order
  - warnings, recommendations, how the plan was chosen, and the assumptions
  - the notice "Preliminary planning estimate — not a certified loading or cargo-securing plan" on every page
- **CSV.** One row per placed unit (load order, coordinates, size, rotation, weight), plus rows for unplaced counts. Names are made safe against spreadsheet formula injection.

- **Container mix report (PDF) and CSV.** For an advised mix, **Download report (all containers)** gives one PDF: a summary page (the chosen containers, totals, cost at the user's rates, why this option, the options compared, special and unplaceable cargo, notes, how the containers were chosen, assumptions once), then each container's full loading report titled "Container 2 of 3 - …", with 3D images for the first 12 containers and one set of page numbers. The CSV has one row per placed unit with `container_no` and `container_type` columns.

Downloads are disabled while the plan is out of date (after the inputs change), so a report always matches the screen.

## Files

| Module | File |
|---|---|
| Container specs | `src/lib/container-iq/containers.ts` |
| Cargo input & validation | `src/lib/container-iq/cargo.ts` |
| CBM calculations | `src/lib/container-iq/cbm.ts` |
| Packing algorithm | `src/lib/container-iq/packing.ts` |
| Weight distribution | `src/lib/container-iq/weight.ts` |
| Plan orchestration, status, warnings, recommendations, out-of-gauge summary | `src/lib/container-iq/plan.ts` |
| Loading routes, loading guides, assumptions per container type | `src/lib/container-iq/guide.ts` |
| Container mix advisor (search, ranking, explanations) | `src/lib/container-iq/advisor.ts` |
| "Explain with AI" summary, prompt and route | `src/lib/container-iq/advise-ai.ts`, `src/app/api/container-iq/advise/route.ts` |
| PDF / CSV reports (single container and container mix) | `src/lib/container-iq/report-pdf.ts`, `report-csv.ts` |
| 3D scene (from placement records), PDF snapshot | `src/lib/container-iq/scene3d.ts` |
| Visualization | `src/components/container-iq/LoadView3D.tsx` (3D), `LoadDiagram.tsx` (top view), `WeightPanel.tsx` |
| UI | `src/components/container-iq/ContainerIQApp.tsx` (steps and auto-planning), `CargoImport.tsx` (step 1), `CargoPanel.tsx` (step 2), `FleetAdvisor.tsx` (step 3), `ResultsPanel.tsx` (each container's plan) |
| Page (SEO, FAQ, structured data) | `src/app/(site)/ai-lab/container-iq/page.tsx`, copy in `src/content/container-iq.ts` |
| Packing-list upload (readers, PDF layout, column mapping, AI reader) | `src/lib/container-iq/import/*`, `src/app/api/container-iq/extract/route.ts`, `src/components/container-iq/CargoImport.tsx` |
| Tests | `tests/container-iq.test.ts`, `tests/container-iq-import.test.ts`, `tests/container-iq-formats.test.ts`, `tests/container-iq-advisor.test.ts` |

## Tests (`npm test`)

The tests cover:
- presets and validation (zero/negative dimensions, invalid weights, impossible quantities)
- CBM and weight
- a single item
- the acceptance case: 100 cartons in a 20 ft container
- mixed sizes, and rotated vs non-rotatable cargo
- payload limits, and oversized cargo (too tall, door height, door width, too long, too wide, too heavy)
- exact boundary fits
- stacking limits (layers, height, top load)
- **no overlaps and no floating cargo** across every strategy on deterministic random shipments
- container size changes, and strategy choice
- performance (3,000 units)
- centre of mass and proportional zone allocation, indicators and an empty plan
- PDF content (with and without the 3D page, and with out-of-gauge cargo and the loading guide) and the CSV
- Open Top: cargo too tall for a dry box's doors goes in from above; over-height only when allowed and never above the limit; door vs roof opening
- Flat Rack: over-width cargo centred with equal overhang, only when allowed, with nothing overlapping it; stacks never above the end walls
- container-type suggestions (Open Top for tall cargo, Flat Rack for wide cargo) and the load-per-metre flag
- the 3D scene: one box per placed unit at its exact position and size, in load order; type and layer filters; every camera angle keeping the whole container in shot
- the container mix advisor: one 20 ft for a small shipment (with the LCL tip); one 40 ft rather than 20 ft containers; a 40 ft + 20 ft mix beating two 40 ft; ranking by the user's rates (and the "fewest containers" alternative); payload-driven choices and the maximum weight per container; high-cube-only cargo; open top and flat rack with the right out-of-gauge settings; cargo that fits nothing; every unit in exactly one container with no overlaps; the time budget; the combined PDF and CSV; the AI summary schema and answer parsing

## Deploy

Nothing extra is needed. It's part of the Next.js site:
1. Run `npm run netlify:upload`.
2. Drag the `netlify-upload` folder onto Netlify → Deploys.
3. Then check `/ai-lab/container-iq` through the menu, by typing the address directly, and after a refresh.

## Test checklist (after deploying)

- [ ] The website header shows an **AI Lab** button. It opens the AI Lab in a new tab, with its own top bar (Lab home, ContainerIQ, LARA AI ↗, Opportunity Finder ↗, website link) and no website header; `/ai-tools` and `/ai-tools/container-iq` redirect to `/ai-lab` and `/ai-lab/container-iq`.
- [ ] Step 1 is **Upload your packing list**; there is no container step.
- [ ] **Upload:** an Excel packing list (title rows, "Carton Dimension (cm)", "Gross Wt/Ctn (kg)", "Qty", totals row). With no further clicks: the green card says how many lines were read, the cargo list (step 2) is filled in cm and kg without the totals row, and step 3 shows the recommended containers. Change **Sizes in** on the card (for example to mm): the cargo and the plan update.
- [ ] Upload a packing list without package sizes (for example a weight-only list). The review card asks for one package size; after entering it, **Use these lines and plan my containers** fills the list and plans.
- [ ] Upload an old `.xls`, a forwarded `.eml` with a packing list attached, a `.zip`, a Word table in inches/lbs and a text PDF in mm. Each is read. Upload a CSV with unfamiliar headings: the columns are guessed, and **Not right? Match the columns** lets you set them.
- [ ] Upload a photo of a packing list, then **Read it with AI**. Complete lines are planned straight away. A free-text document shows "We couldn't find cargo lines" with **Read it with AI**; only after you press it does the AI read it (needs `GEMINI_API_KEY`).
- [ ] **Try an example shipment** fills the list and plans. **Enter the cargo by hand** adds a row and focuses it; **Plan my containers** plans it, and an incomplete row shows field errors instead.
- [ ] Add 30 pallets of 120 × 100 × 150 cm at 300 kg (not stackable): **1 × 40 ft + 1 × 20 ft** (3 TEU) is recommended, with **2 × 40 ft** as *One container type*. Change the quantity to 20: about a second later the plan updates by itself (1 × 40 ft), without pressing anything.
- [ ] Enter rates (for example 20 ft 1,200, 40 ft 1,100, 40 ft HC 1,150): the plan re-ranks by cost on its own and shows totals in the chosen currency. Set **Maximum cargo weight per container** and check no container goes over it.
- [ ] Add a 400 × 200 × 300 cm machine at 8,000 kg: it's planned in a **20 ft Open Top** as over-height cargo (banner about 69 cm above the walls, no roof in 3D, "From above by crane" in the Loading guide). A 420 × 275 × 255 cm excavator with rotation off goes on a **Flat Rack** with overhang. **Explain with AI** returns a headline and points that use only the numbers on screen.
- [ ] In each container's 3D view: drag to rotate, try the **Top / Side / Doors** angles, Ctrl + scroll to zoom (plain scrolling still scrolls the page), hover and click boxes, and check the **Weight distribution** tab.
- [ ] **Download report (all containers)** gives one PDF with a summary page and every container's plan; **CSV** opens in a spreadsheet. **Reset** clears everything, including step 1.
- [ ] On a phone, the forms stack, the 3D view fits the screen (a sideways swipe rotates, a vertical swipe scrolls the page), the top view scrolls sideways, and the page itself doesn't scroll sideways.

## Future expansion (not in this version)

The modules are separate, so these can be added later without touching the core maths:
- drag-and-drop positioning
- advanced optimisation
- trucks and trailers
- pallet templates
- Excel/CSV import
- freight cost estimates
- optional AI explanations
