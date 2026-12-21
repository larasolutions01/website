/**
 * Copy for the LARA ContainerIQ page (/ai-lab/container-iq). FAQ figures are
 * generated from the same container presets the tool uses, so they never drift.
 */
import { getPreset, internalCbm, presetsOfKind } from "@/lib/container-iq/containers";

const vol = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const kg = (n: number) => n.toLocaleString("en-IN");
const presetLine = presetsOfKind("dry").map((p) => `${p.name.replace(" Container", "")}: about ${vol(internalCbm(p.spec))} m³ internal volume and ${kg(p.spec.maxPayload)} kg maximum payload`).join("; ");

const ot = getPreset("20ot").spec;
const fr20 = getPreset("20fr").spec;
const fr40 = getPreset("40fr").spec;

export const CONTAINER_IQ_DISCLAIMER =
  "ContainerIQ provides preliminary loading estimates for planning purposes only. Verify container dimensions, payload limits, stacking strength, floor loading, cargo securing, weight distribution, and applicable transport requirements before loading or shipping.";

export const containerIqSteps = [
  { title: "Upload your packing list", body: "Drop in a packing list, invoice, spreadsheet, e-mail or photo — any format. ContainerIQ reads the descriptions, sizes, weights and quantities for you; no forms to fill in. No document? Type the cargo in instead." },
  { title: "Get the best containers, planned", body: "ContainerIQ picks the most cost-effective mix of 20 ft, 40 ft and High Cube containers (adding an Open Top or Flat Rack for oversized cargo), checks every size, door and payload limit, and arranges each container with a deterministic packing algorithm. Fix anything in the cargo list and the plan updates by itself." },
  { title: "Review and export", body: "Explore the plan in 3D, follow the step-by-step loading guide for your container type, check weight distribution, then download a PDF report or CSV to share with your team." },
];

export const containerIqFaq: { question: string; answer: string }[] = [
  {
    question: "How do I calculate the CBM of a shipment?",
    answer:
      "Multiply length × width × height in centimetres and divide by 1,000,000 to get cubic metres (CBM) per item, then multiply by the quantity. For example, a 60 × 40 × 40 cm carton is 0.096 m³, so 100 cartons are 9.6 m³. ContainerIQ does this for every cargo type and adds them up.",
  },
  {
    question: "How much fits in a 20 ft, 40 ft or 40 ft High Cube container?",
    answer: `Typical reference figures are — ${presetLine}. Real containers vary by manufacturer, carrier and condition, so confirm the figures for your actual equipment — and you can set a lower maximum cargo weight per container for road, rail or carrier limits.`,
  },
  {
    question: "What is an Open Top container and how is it loaded?",
    answer: `An Open Top is a steel box without a rigid roof: it has removable roof bows, a tarpaulin cover and a door header that swings out. Tall or heavy cargo is lifted in from above by crane through the roof opening, or moved in through the doors with the header swung out. A 20 ft Open Top is typically about ${ot.length} × ${ot.width} × ${ot.height} cm inside with a roof opening of about ${ot.roofLength} × ${ot.roofWidth} cm. Cargo taller than the walls can travel as out-of-gauge cargo, but the tarpaulin then can't be closed over it.`,
  },
  {
    question: "What is a Flat Rack and how should cargo be positioned on it?",
    answer: `A Flat Rack is a strong deck with two end walls and no side walls or roof, used for heavy machinery, vehicles, boats, pipes and cargo too wide or tall for a box. Cargo goes on from the sides or above by crane or forklift. Centre each piece across the width so any overhang is equal on both sides, keep the centre of gravity low and near the middle, spread heavy loads with timber bedding (the full payload only applies when the load is spread evenly) and lash to the rings on the side rails, corner posts and floor. Typical figures: 20 ft about ${fr20.length} cm between the end walls, ${fr20.width} cm deck width, ${fr20.height} cm end walls and ${kg(fr20.maxPayload)} kg payload; 40 ft about ${fr40.length} × ${fr40.width} × ${fr40.height} cm and ${kg(fr40.maxPayload)} kg.`,
  },
  {
    question: "What does out of gauge (OOG) mean?",
    answer:
      "Out-of-gauge cargo sticks out beyond a container's standard envelope: taller than the walls of an Open Top or the end walls of a Flat Rack (over-height), or wider than the standard 2.44 m container width (over-width). It needs carrier approval and special stowage, usually costs extra, and road or rail legs may need permits. ContainerIQ plans it automatically in an Open Top or Flat Rack (up to 600 cm tall and 150 cm overhang each side) and shows exactly how far each item sticks out.",
  },
  {
    question: "Which container should I choose for tall or wide cargo?",
    answer:
      "If cargo is too tall for a standard container's doors, an Open Top lets you lift it in from above. If it's too wide, or both wide and tall, a Flat Rack lets it overhang the deck. ContainerIQ does this for you: cargo that doesn't fit a closed container is planned in the right special container automatically, with its out-of-gauge settings.",
  },
  {
    question: "How many containers do I need for my shipment?",
    answer:
      "Upload your packing list (or type in the cargo). ContainerIQ tries mixes of 20 ft, 40 ft and 40 ft High Cube containers, packs your actual cargo into each one — respecting sizes, door openings, stacking rules and payload — and keeps only the mixes that carry everything. It then recommends one, shows alternatives such as the fewest containers or a single container type, and gives you a full loading plan for every container. Cargo too tall or wide for a closed container is planned in an Open Top or Flat Rack automatically.",
  },
  {
    question: "How does ContainerIQ choose the most cost-effective containers?",
    answer:
      "If you enter your own freight rate for each container type (from your forwarder's quote, in any currency), the mixes are ranked by total cost. Without rates, they're ranked by container space in TEU (a 20 ft is 1 TEU, a 40 ft is 2), then by the fewest containers — ContainerIQ never guesses prices. It also points out when weight rather than space decides the number of containers, and when a nearly empty last container might be cheaper to ship as LCL. You can set a maximum cargo weight per container for road or rail limits, and ask AI to explain the options in plain language.",
  },
  {
    question: "Can I upload a packing list instead of typing the cargo?",
    answer:
      "Yes — in almost any format: PDF, Excel (.xlsx, .xls, .ods, Numbers), CSV, Word (.docx, .doc, .odt), RTF, PowerPoint, web pages, JSON, e-mails (.eml and Outlook .msg, including their attachments), ZIP files and photos. ContainerIQ finds the description, sizes, weights, quantities, package types and handling notes such as “do not stack”, converts units and skips totals rows. When every line has a size and a weight, the cargo goes straight into the planner (you can still change the units or see what was read); if something is missing, such as package sizes, it asks for just that. If it can't tell which column is which, you can match the columns yourself. Everything is read in your browser first; if the package sizes can't be found there (photos, scans, unusual layouts), the document is checked by AI automatically — you can switch that off for confidential documents.",
  },
  {
    question: "Why doesn't my cargo fit when its CBM is less than the container volume?",
    answer:
      "Volume alone doesn't decide fit. Boxes leave gaps they can't fill, some cargo can't be rotated or stacked, items must pass through the door opening, and the payload limit can be reached first. That's why ContainerIQ arranges each unit geometrically instead of only comparing volumes.",
  },
  {
    question: "What's the difference between theoretical and actual utilization?",
    answer:
      "Theoretical utilization compares the total volume of all your cargo with the container's internal volume. Actual loaded utilization counts only the units ContainerIQ managed to place. If some units are unplaced, the two numbers differ.",
  },
  {
    question: "Does ContainerIQ stack cargo?",
    answer:
      "Only when you allow it for a cargo type. Stacks contain identical units of that type resting fully on each other, limited by your maximum layers, the container height and the optional maximum top load. Pallets are treated as non-stackable unless you switch stacking on.",
  },
  {
    question: "How is weight distribution calculated?",
    answer:
      "ContainerIQ uses the weight and centre of every placed stack: centre of mass = Σ(weight × centre position) ÷ Σ(weight). It also splits the container into front, middle and door-end thirds and compares the left and right halves. The flags are configurable planning indicators, not certified safety limits.",
  },
  {
    question: "Can I rely on the loading plan as a safe, compliant stowage plan?",
    answer:
      "No. ContainerIQ is a preliminary planning tool. It does not certify packaging strength, stability, floor loading, axle loads, cargo securing or CTU Code compliance, and a successful geometric fit doesn't guarantee safe loading. Have a qualified professional verify the plan before loading or shipping.",
  },
  {
    question: "Is ContainerIQ free, and is my cargo data stored?",
    answer:
      "It's completely free — you only need the one free AI Lab account, which opens every tool. All calculations run in your browser and your cargo details stay on your device — nothing is uploaded to LARA Solutions or stored after you close the page. Uploaded packing lists are read in your browser too; only if the sizes can't be found there is the document sent to Google Gemini to pick out the cargo lines (you can switch this off), and only if you choose “Explain with AI” are the container options (with cargo names, sizes and weights) sent to Gemini for an explanation.",
  },
  {
    question: "Can I download or share the loading plan?",
    answer:
      "Yes. Download a PDF loading report with the container details, cargo summary, a 3D view and a scaled top-view diagram, stack coordinates, weight distribution, warnings and assumptions, or a CSV with the position of every placed unit. For a mix of containers, one report covers them all: a summary of the chosen containers and the options compared, then every container's full plan.",
  },
  {
    question: "What kinds of cargo does ContainerIQ support?",
    answer:
      "Rectangular cartons, pallets, crates, machinery and other cargo that can be planned as a rectangular block, in standard dry containers, Open Tops and Flat Racks. It doesn't model irregular shapes, liquids or bulk cargo, hazardous goods requirements, refrigerated equipment, over-length cargo on folded flat racks, or lashing calculations.",
  },
];
