# LARA QSR Compass

Free restaurant location and feasibility planner at **`/ai-lab/qsr-compass`** (LARA AI Lab). No sign-up, no paid service, and no AI: every number is calculated in the browser by plain TypeScript.

*Know Where. Know Why. Know What It Takes.*

## What's built (Phase 1 MVP)

| Step | Module | What it does | Code |
|---|---|---|---|
| 1 | Profile | Category, stage, city, customers, price, AOV, budget, channels, dayparts. These inputs shape every later step. | `steps/ProfileStep.tsx` |
| 2 | **FormatFit** | Compares 5 formats (high-street takeaway, dine-in, mall kiosk, cloud kitchen, compact counter) on the visitor's own costs. Returns *Potentially suitable / Requires further validation / Not feasible*, each with reasons. Never just picks the cheapest. | `lib/qsr-compass/formats.ts` |
| 3 | **SiteDNA** + **DaypartDNA** | Scores up to 3 sites 0–100 on 6 weighted criteria (adjustable weights). Every criterion is marked verified, user-estimated or missing. Missing evidence makes the score provisional, or incomplete below 50%; it never scores as zero or perfect. A failed critical premises check blocks the site. The daypart heatmap uses the visitor's own counts only, and comes with a field-research plan. | `sites.ts`, `dayparts.ts` |
| 4 | **ProfitGate** | Contribution per order by channel (GST, food %, packaging, aggregator, fees, discounts, delivery), break-even orders/day, operating result, target volume, payback with ramp-up, 3 editable scenarios, sensitivity (rent, orders, commission, tornado) and cost composition. | `finance.ts` |
| 5 | **No-Go Engine** | 4 gates (operational, financial, demand evidence, execution) → *Proceed / More evidence / High-risk / Blocked*, each explained with the visitor's facts. Downloadable `.txt` checklist. | `nogo.ts` |
| 6 | **DemandProof** + **TractionLoop** | Experiment planner with results (interest kept separate from paid purchases, CAC, conversion, sample-size helper). Rule-based 30-day plan whose budget is tied to contribution per order (affordable and target CAC). | `demand.ts`, `traction.ts` |
| 7 | Report | Dashboard with KPIs and 8 sections, a **PDF** (jsPDF, lazy-loaded), JSON export/import, and an optional consultation form. | `report.ts`, `report-pdf.ts` |

There's also a **fictional sample, UrbanBite Burgers (Thane)**, in `sample.ts`. It's labelled fictional everywhere, including the PDF. Its sites are invented, Site C is blocked by a mall cooking restriction, and the sample's verdict is *High-risk*: working capital doesn't cover the ramp-up losses.

## Where things live

- Page (SEO, FAQ, JSON-LD): `src/app/ai-lab/qsr-compass/page.tsx`, with copy in `src/content/qsr-compass.ts`
- App shell: `src/components/qsr-compass/QsrCompassApp.tsx`. It handles state, autosave to `localStorage` (`lara-qsr-compass:v1`), the stepper, the toolbar and the PDF.
- Charts: `src/components/qsr-compass/charts.tsx`. These are dependency-free SVG charts with hover tooltips. The palette (brand blue, orange, violet) was checked for colour-blind safety.
- Consultation: `POST /api/qsr-compass/consult` uses the shared lead pipeline with lead type `qsr_consult`, shown in /admin/leads. It sends only the visitor's typed fields, plus the short results summary if they tick the box. Site addresses, rents and the model are never sent.
- Linked from the AI Lab tab bar, the AI Lab home card, the footer, `sitemap.xml`, `llms.txt` and the privacy policy (`/privacy#qsr-compass`).
- Tests: `tests/qsr-compass.test.ts` (32 tests). They cover positive, zero and negative contribution, zero fixed costs, missing data, channel mixes, commission changes, operating days, custom weights, missing evidence, blockers, multiple sites, scenarios, PDF content, save/restore, import sanitising and recalculation after edits.

## Setup and deployment

No new environment variables and no new dependencies. jsPDF and lucide were already installed. The page is statically rendered and the tool runs on the client, so direct links and refreshes work on any host. The consultation form uses the same lead channels as the contact form (Supabase / Resend / CRM webhook; see `.env.example`).

Check with `npx tsc --noEmit -p .` and `npx vitest run`.

## Deliberately not built (Phase 2/3, not claimed anywhere)

- Map API, travel-time catchments and licensed competitor data. The UI says that map lookup isn't connected.
- POS or sales imports, branch analytics, cannibalisation and multi-outlet planning.
- AI explanations. These could be added later on the existing Gemini route as an opt-in. The tool must keep working without them.
- Shareable report links. There are none, by design, because analyses stay on the visitor's device.
