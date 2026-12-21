import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { PageHero } from "@/components/ui/PageHero";
import { JsonLd, Section, SectionHeader } from "@/components/ui/Section";
import { ButtonLink } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { ContainerIQApp } from "@/components/container-iq/ContainerIQApp";
import { LabGate } from "@/components/ai-lab/LabGate";
import { ContainerGraphic } from "@/components/container-iq/ContainerGraphic";
import { CONTAINER_IQ_DISCLAIMER, containerIqFaq, containerIqSteps } from "@/content/container-iq";
import { AI_LAB_PATH, CONTAINER_IQ_PATH } from "@/content/tools";
import { site } from "@/content/site";
import { absoluteUrl, faqJsonLd, orgRef, pageMetadata } from "@/lib/seo";

const TITLE = "Free Container Loading Calculator & CBM Planner | LARA ContainerIQ";
const DESCRIPTION =
  "Plan container loads for free: calculate cargo CBM, find the most cost-effective mix of containers, see a 3D loading plan for 20 ft, 40 ft, High Cube, Open Top and Flat Rack containers, and check weight distribution. Free with an AI Lab account.";

export const metadata = pageMetadata({ title: TITLE, description: DESCRIPTION, path: CONTAINER_IQ_PATH, absoluteTitle: true });

const crumbs = [
  { name: "Home", path: "/" },
  { name: "AI Lab", path: AI_LAB_PATH },
  { name: "ContainerIQ", path: CONTAINER_IQ_PATH },
];

export default function ContainerIQPage() {
  return (
    <>
      <PageHero
        eyebrow="LARA ContainerIQ · 100% free"
        title="Plan Every Load."
        gradientTitle="Maximize Every Container."
        intro={
          <>
            Upload your packing list and get the most cost-effective containers, a 3D loading plan for each one and the weight distribution — in seconds.
            <span className="mt-3 block text-base text-white/70">Smarter Loading. Better Utilization. Free container loading planner and CBM calculator — one free AI Lab account, runs in your browser.</span>
          </>
        }
        crumbs={crumbs}
        className="pb-14 sm:pb-16"
        aside={
          <div className="hidden lg:block">
            <ContainerGraphic className="w-full drop-shadow-2xl" />
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="#ciq-tool" arrow>
            Start planning
          </ButtonLink>
          <ButtonLink href="#how-it-works" variant="glass">
            How it works
          </ButtonLink>
        </div>
        <Link href={AI_LAB_PATH} className="mt-5 inline-flex items-center gap-1.5 text-sm text-white/70 hover:text-white">
          <ArrowLeft aria-hidden className="size-4" /> Back to LARA AI Lab
        </Link>
      </PageHero>

      <section aria-label="ContainerIQ planner" className="section-theme theme-light bg-[#f3f6fc] py-10 sm:py-14">
        <div className="container-x">
          <p className="mb-6 flex items-start gap-2 rounded-xl border border-[#fab219]/50 bg-[#fab219]/[0.08] px-4 py-3 text-sm text-fg">
            <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-[#a86a00]" />
            {CONTAINER_IQ_DISCLAIMER}
          </p>
          <LabGate next={CONTAINER_IQ_PATH}>
            <ContainerIQApp />
          </LabGate>
        </div>
      </section>

      <Section id="how-it-works" labelledBy="ciq-how-title" theme="sky">
        <SectionHeader id="ciq-how-title" eyebrow="How it works" title="From cargo list to loading plan in three steps" className="mb-10" />
        <ol className="grid gap-4 md:grid-cols-3">
          {containerIqSteps.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 0.06} className="card-surface rounded-2xl p-6">
              <span className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-electric to-aqua font-display text-lg font-semibold text-white">{i + 1}</span>
              <h3 className="mt-4 text-lg font-semibold text-fg">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-body">{s.body}</p>
            </Reveal>
          ))}
        </ol>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            { title: "Cargo fit & CBM", body: "CBM = L × W × H (cm) ÷ 1,000,000 per unit. Totals, weight and theoretical vs actual utilization are calculated exactly — no AI guesswork." },
            { title: "Visual loading planner", body: "A deterministic packing algorithm places every unit inside the container walls and door opening, without overlaps, and shows the result in an interactive 3D view you can rotate, plus a to-scale top view." },
            { title: "Weight distribution", body: "Centre of mass, front/middle/door-end weight and left/right balance — computed from where each stack actually sits." },
            { title: "Best container mix", body: "Tries mixes of 20 ft, 40 ft and High Cube containers with your real cargo and recommends the one that carries everything at the lowest cost — by your own rates, or by container space. AI can explain the options." },
          ].map((f) => (
            <div key={f.title} className="rounded-2xl border border-line bg-white p-6">
              <h3 className="font-semibold text-fg">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-body">{f.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section labelledBy="ciq-faq-title">
        <SectionHeader id="ciq-faq-title" eyebrow="FAQ" title="Container loading & CBM questions" className="mb-10" />
        <div className="mx-auto max-w-3xl divide-y divide-line rounded-2xl border border-line bg-white">
          {containerIqFaq.map((q) => (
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

      <Section theme="dark" labelledBy="ciq-cta-title">
        <div className="mx-auto max-w-3xl text-center">
          <h2 id="ciq-cta-title" className="font-display text-3xl font-semibold text-white sm:text-4xl">
            Need smarter logistics solutions for your business?
          </h2>
          <p className="mt-4 text-lg text-white/75">
            LARA Solutions helps businesses improve freight operations, supply chain visibility, automation, and operational efficiency through technology-driven solutions.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/solutions/supply-chain-intelligence" arrow>
              Explore our logistics services
            </ButtonLink>
            <ButtonLink href="/contact?service=Supply%20Chain%20Intelligence" variant="glass">
              Contact LARA Solutions
            </ButtonLink>
          </div>
          <p className="mt-6 text-sm text-white/60">
            Or email{" "}
            <a href={`mailto:${site.contact.email}`} className="underline hover:text-white">
              {site.contact.email}
            </a>
            . You never need to share your details to use ContainerIQ.
          </p>
          <p className="mt-10 text-sm text-white/50">Built by LARA Solutions — Automate. Optimize. Grow.</p>
        </div>
      </Section>

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "LARA ContainerIQ",
          alternateName: "ContainerIQ container loading planner",
          description: DESCRIPTION,
          url: absoluteUrl(CONTAINER_IQ_PATH),
          applicationCategory: "BusinessApplication",
          applicationSubCategory: "Container loading and CBM calculator",
          operatingSystem: "Any (web browser)",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
          featureList: [
            "Cargo CBM and gross weight calculator",
            "Container mix advisor: the most cost-effective mix of 20 ft, 40 ft and High Cube containers for a whole shipment, ranked by your own freight rates or by TEU",
            "20 ft, 40 ft, 40 ft High Cube, Open Top and Flat Rack containers, chosen automatically",
            "Out-of-gauge planning (over-height and over-width) with a loading guide for each container type",
            "Upload a packing list in any format (PDF, Excel, Word, e-mail, ZIP or a photo) and the cargo is read and planned automatically",
            "Interactive 3D container loading view with layer cut-away and a to-scale top view",
            "Preliminary weight distribution and centre of mass",
            "PDF loading report and CSV export",
          ],
          provider: orgRef(),
        }}
      />
      <JsonLd data={faqJsonLd(containerIqFaq, CONTAINER_IQ_PATH)} />
    </>
  );
}
