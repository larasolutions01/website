/** Copy for the LARA QSR Compass page (/ai-lab/qsr-compass). */

export const QSR_COMPASS_TAGLINE = "Know Where. Know Why. Know What It Takes.";

export const QSR_COMPASS_DISCLAIMER =
  "QSR Compass is a free decision-support tool. It calculates only from the assumptions you enter and does not guarantee restaurant success, predict revenue, or give legal, regulatory, tax or investment advice. Validate everything on the ground before signing a lease.";

export const qsrSteps = [
  { title: "Define your QSR", body: "Category, customers, price point, order value, budget and sales channels." },
  { title: "Compare outlet formats", body: "High-street takeaway, dine-in, mall kiosk, cloud kitchen and compact counter — on your own cost estimates." },
  { title: "Add potential locations", body: "Score up to three sites on six weighted criteria and map demand by time of day from your own counts." },
  { title: "Analyze financial feasibility", body: "Contribution per order, break-even orders a day, scenarios, sensitivity and payback." },
  { title: "Evaluate risks & evidence", body: "Four decision gates that can say proceed, gather more evidence, reassess — or stop." },
  { title: "Build a demand validation plan", body: "Plan real-world tests and a 30-day launch plan tied to what each order earns." },
  { title: "Get your decision report", body: "A professional PDF report with every number traced back to your inputs." },
];

export const qsrFaq: { question: string; answer: string }[] = [
  {
    question: "How do I calculate break-even orders per day for a restaurant?",
    answer:
      "First work out the contribution per order: the net order value (excluding GST) minus everything that varies with each order — ingredients, packaging, aggregator commission, payment fees, discounts and delivery costs. Then divide your monthly fixed costs (rent, salaries, utilities and overheads) by contribution per order × operating days. Example: ₹3,00,000 fixed costs ÷ (₹125 × 30 days) = 80 orders a day. If each order makes nothing or loses money, no volume will break even — QSR Compass shows that instead of a misleading number.",
  },
  {
    question: "Is a cloud kitchen cheaper than a dine-in restaurant?",
    answer:
      "Usually it needs less rent and setup money, but almost every order pays aggregator commission, so each order earns less. That means it can need more orders a day to cover its fixed costs than you'd expect. FormatFit compares cloud kitchen, dine-in, high-street takeaway, mall kiosk and compact counter on your own figures — fixed costs, contribution per order, break-even and capacity — rather than assuming the cheapest format wins.",
  },
  {
    question: "How does QSR Compass score a restaurant location?",
    answer:
      "Each site gets a 0–100 score on six criteria — customer fit and demand evidence (25%), rent and financial feasibility (25%), accessibility and visibility (15%), competition and differentiation (15%), delivery suitability (10%) and infrastructure and regulatory feasibility (10%). You can change the weights. Every input is marked as verified, user-estimated or missing; missing evidence makes the score provisional instead of being counted as zero.",
  },
  {
    question: "What is a good rent-to-sales ratio for a QSR?",
    answer:
      "A common rule of thumb is to keep rent and maintenance well under a fifth of sales; QSR Compass scores a site highest when occupancy cost is about 8% of estimated sales or less and lowest at 25% or more. Treat this as a starting point, not a benchmark for your market — what matters is whether your own numbers cover your costs.",
  },
  {
    question: "Does QSR Compass predict my restaurant's revenue?",
    answer:
      "No. It never invents footfall, competitor counts or sales. It calculates from the order volumes, prices and costs you enter, shows what changes if they're wrong (scenarios and sensitivity), and tells you which evidence to gather — like footfall counts, a pop-up or pre-orders — before you invest.",
  },
  {
    question: "What does the No-Go Engine do?",
    answer:
      "It checks four independent gates — operational feasibility, financial feasibility, demand evidence and execution readiness — and returns one of four statuses: proceed to the next validation step, more evidence required, high-risk — reassess, or blocked — critical issue identified. Each status is explained with the facts you entered, and you can download a checklist of unresolved issues. It is decision support, not an approval to sign a lease.",
  },
  {
    question: "Is QSR Compass free, and is my data private?",
    answer:
      "Yes, it's free with no sign-up. Everything is calculated in your browser and saved only on your device; you can export or import your analysis as a file. Nothing is sent to LARA Solutions unless you choose to request a consultation — and even then, only the details you type plus an optional short summary you can see before sending.",
  },
  {
    question: "Does it work for cities outside India?",
    answer:
      "The calculations work anywhere — enter your own prices and costs. Some defaults and labels (₹, GST, FSSAI licences) are written for India, so adjust the tax setting and checks for your market.",
  },
];
