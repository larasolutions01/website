import Link from "next/link";
import { ArrowLeft, Calculator, Compass, FlaskConical, LayoutGrid, MapPinned, ShieldAlert, ShieldCheck } from "lucide-react";
import { PageHero } from "@/components/ui/PageHero";
import { JsonLd, Section, SectionHeader } from "@/components/ui/Section";
import { ButtonLink } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { QsrCompassApp } from "@/components/qsr-compass/QsrCompassApp";
import { ConsultButton, HeroActions } from "@/components/qsr-compass/HeroActions";
import { CompassGraphic } from "@/components/qsr-compass/CompassGraphic";
import { QSR_COMPASS_DISCLAIMER, QSR_COMPASS_TAGLINE, qsrFaq, qsrSteps } from "@/content/qsr-compass";
import { AI_LAB_PATH, QSR_COMPASS_PATH } from "@/content/tools";
import { site } from "@/content/site";
import { absoluteUrl, faqJsonLd, orgRef, pageMetadata } from "@/lib/seo";

const TITLE = "Free QSR Location & Restaurant Break-Even Calculator | LARA QSR Compass";
const DESCRIPTION =
  "Free restaurant feasibility tool for India: compare QSR locations, cloud kitchen vs dine-in and other formats, calculate break-even orders per day, test scenarios, check risks and plan demand validation. No sign-up.";

export const metadata = pageMetadata({ title: TITLE, description: DESCRIPTION, path: QSR_COMPASS_PATH, absoluteTitle: true });

const crumbs = [
  { name: "Home", path: "/" },
  { name: "AI Lab", path: AI_LAB_PATH },
  { name: "QSR Compass", path: QSR_COMPASS_PATH },
];

const modules = [
  { icon: LayoutGrid, name: "FormatFit", body: "Compares five outlet formats on your costs, capacity and customers — and explains which fit, instead of picking the cheapest." },
  { icon: MapPinned, name: "SiteDNA", body: "Weighted 0–100 site scores with every input marked verified, user-estimated or missing." },
  { icon: Compass, name: "DaypartDNA", body: "A heatmap of when demand may come, built only from your own counts or comparable sales." },
  { icon: Calculator, name: "ProfitGate", body: "Contribution per order, break-even, channel margins, three scenarios, sensitivity and payback." },
  { icon: ShieldAlert, name: "No-Go Engine", body: "Four decision gates that are willing to say “stop” — with a downloadable checklist of open issues." },
  { icon: FlaskConical, name: "DemandProof & TractionLoop", body: "Pre-launch experiments that separate interest from purchases, and a 30-day launch plan tied to unit economics." },
];

export default function QsrCompassPage() {
  return (
    <>
      <PageHero
        eyebrow="LARA QSR Compass · Free to explore"
        title="The Right Location Is"
        gradientTitle="Only Half the Equation."
        intro={
          <>
            Compare locations, explore QSR formats, understand your break-even point, and validate customer demand before making a major investment.
            <span className="mt-3 block text-base text-white/70">{QSR_COMPASS_TAGLINE} Free, no sign-up, and it runs in your browser.</span>
          </>
        }
        crumbs={crumbs}
        photo="ind-smb"
        className="pb-14 sm:pb-16"
        aside={
          <div className="hidden lg:block">
            <CompassGraphic className="w-full drop-shadow-2xl" />
            <p className="mt-2 text-center text-xs text-white/50">Illustration. Your report is calculated from your own inputs.</p>
          </div>
        }
      >
        <HeroActions />
        <Link href={AI_LAB_PATH} className="mt-5 inline-flex items-center gap-1.5 text-sm text-white/70 hover:text-white">
          <ArrowLeft aria-hidden className="size-4" /> Back to LARA AI Lab
        </Link>
      </PageHero>

      <section id="qsr-tool" aria-label="QSR Compass analysis" className="section-theme theme-light scroll-mt-20 bg-[#f3f6fc] py-10 sm:py-14">
        <div className="container-x">
          <p className="mb-6 flex items-start gap-2 rounded-xl border border-[#fab219]/50 bg-[#fab219]/[0.08] px-4 py-3 text-sm text-fg">
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-[#a86a00]" />
            {QSR_COMPASS_DISCLAIMER}
          </p>
          <QsrCompassApp />
        </div>
      </section>

      <Section id="how-it-works" labelledBy="qsr-how-title" theme="sky">
        <SectionHeader
          id="qsr-how-title"
          eyebrow="How it works"
          title={
            <>
              Seven steps from idea to <span className="text-gradient">evidence-based decision</span>
            </>
          }
          description="A guided restaurant feasibility analysis — QSR location analysis, a restaurant break-even calculator, format comparison and a launch plan in one free tool."
          className="mb-10"
        />
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {qsrSteps.map((s, i) => (
            <Reveal as="li" key={s.title} delay={(i % 4) * 0.05} className="card-surface rounded-2xl p-5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-electric to-aqua font-display font-semibold text-white">{i + 1}</span>
              <h3 className="mt-3 font-semibold text-fg">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{s.body}</p>
            </Reveal>
          ))}
        </ol>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {modules.map((m) => (
            <div key={m.name} className="rounded-2xl border border-line bg-white p-6">
              <m.icon aria-hidden className="size-6 text-electric" />
              <h3 className="mt-3 font-semibold text-fg">{m.name}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{m.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section labelledBy="qsr-faq-title">
        <SectionHeader id="qsr-faq-title" eyebrow="FAQ" title="Restaurant location & feasibility questions" className="mb-10" />
        <div className="mx-auto max-w-3xl divide-y divide-line rounded-2xl border border-line bg-white">
          {qsrFaq.map((q) => (
            <details key={q.question} className="group p-5">
              <summary className="cursor-pointer list-none font-semibold text-fg marker:hidden">
                <span className="flex items-start justify-between gap-4">
                  {q.question}
                  <span aria-hidden className="text-accent transition-transform group-open:rotate-45">
                    +
                  </span>
                </span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-body">{q.answer}</p>
            </details>
          ))}
        </div>
      </Section>

      <Section theme="dark" labelledBy="qsr-cta-title">
        <div className="mx-auto max-w-3xl text-center">
          <h2 id="qsr-cta-title" className="font-display text-3xl font-semibold text-white sm:text-4xl">
            Planning to Invest in a QSR? Validate Your Decision Before You Commit.
          </h2>
          <p className="mt-4 text-lg text-white/75">
            LARA Solutions can help you turn preliminary location analysis into an evidence-based feasibility study, local demand validation, and a customer growth strategy.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ConsultButton />
            <ButtonLink href="/" variant="glass">
              Explore LARA Solutions
            </ButtonLink>
          </div>
          <p className="mt-6 text-sm text-white/60">
            Or email{" "}
            <a href={`mailto:${site.contact.email}`} className="underline hover:text-white">
              {site.contact.email}
            </a>
            . You never need to share your details to use QSR Compass.
          </p>
          <p className="mt-10 text-sm text-white/50">Built by LARA Solutions — Automate. Optimize. Grow.</p>
        </div>
      </Section>

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "LARA QSR Compass",
          alternateName: "QSR Compass restaurant location and feasibility tool",
          description: DESCRIPTION,
          url: absoluteUrl(QSR_COMPASS_PATH),
          applicationCategory: "BusinessApplication",
          applicationSubCategory: "Restaurant location analysis and break-even calculator",
          operatingSystem: "Any (web browser)",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
          featureList: [
            "Outlet format comparison: high-street takeaway, dine-in QSR, mall kiosk, cloud kitchen and compact counter",
            "Weighted location scoring for up to three candidate sites with evidence tracking",
            "Daypart demand heatmap from the user's own observations",
            "Restaurant break-even calculator with channel margins, GST handling, scenarios, sensitivity and payback",
            "No-Go risk checker with four decision gates and a downloadable checklist",
            "Pre-launch demand validation planner and 30-day customer acquisition plan",
            "PDF decision report and JSON export",
          ],
          provider: orgRef(),
        }}
      />
      <JsonLd data={faqJsonLd(qsrFaq, QSR_COMPASS_PATH)} />
    </>
  );
}
