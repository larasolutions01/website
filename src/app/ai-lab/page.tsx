import { MousePointerClick, ShieldCheck, Copy, UserPlus, Calculator, LayoutGrid, Scale, MapPinned, ShieldAlert, Store } from "lucide-react";
import { ContainerGraphic } from "@/components/container-iq/ContainerGraphic";
import { AI_LAB_PATH, CONTAINER_IQ_PATH, QSR_COMPASS_PATH } from "@/content/tools";
import { CompassGraphic } from "@/components/qsr-compass/CompassGraphic";
import { aiTools, toolPath } from "@/lib/ai-tools/registry";
import { ToolCard } from "@/components/ai-tools/ToolCard";
import { PageHero } from "@/components/ui/PageHero";
import { JsonLd, Section, SectionHeader } from "@/components/ui/Section";
import { Reveal } from "@/components/ui/Reveal";
import { ButtonLink } from "@/components/ui/Button";
import { CtaBand } from "@/components/content/CtaBand";
import { LabWelcome } from "@/components/ai-lab/LabGate";
import { absoluteUrl, orgRef, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "LARA AI Lab — Free AI & Logistics Tools",
  description: "Free tools from LARA Solutions: the LARA ContainerIQ container loading planner, LARA QSR Compass restaurant location and feasibility planner, and five AI writing and growth tools.",
  path: AI_LAB_PATH,
});

const steps = [
  { icon: UserPlus, title: "Create a free account", body: "Sign up in the AI Lab with your email or Google. It takes under a minute, there's no card, and it opens every tool." },
  { icon: MousePointerClick, title: "Pick a tool, write a brief", body: "Choose captions, an email, a bio, SEO copy or growth ideas, then add a topic, a few details and a tone." },
  { icon: Copy, title: "Copy and use", body: "Get several options in seconds, copy the one you like, and edit it to sound like you." },
];

export default function AiToolsPage() {
  return (
    <>
      <PageHero
        eyebrow="LARA AI Lab"
        title="Free Tools for"
        gradientTitle="Growing Businesses."
        intro="Practical tools from LARA Solutions, all in one place: plan container loads with ContainerIQ, test restaurant locations and break-even with QSR Compass, and write captions, emails, bios and SEO copy with five AI tools."
        photo="team-laptop"
        crumbs={[
          { name: "Home", path: "/" },
          { name: "AI Lab", path: AI_LAB_PATH },
        ]}
      >
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href={CONTAINER_IQ_PATH} arrow>
            Launch ContainerIQ
          </ButtonLink>
          <ButtonLink href="#tools" variant="glass">
            Explore the AI tools
          </ButtonLink>
        </div>
        <p className="mt-3 text-sm text-white/70">Sign up once — free, no card — and use every tool right here.</p>
      </PageHero>

      <section id="start" aria-label="Your AI Lab account" className="section-theme theme-light scroll-mt-28 bg-[#f3f6fc] py-10 sm:py-14">
        <div className="container-x">
          <LabWelcome />
        </div>
      </section>

      <Section labelledBy="featured-title" className="pb-0 sm:pb-0">
        <Reveal className="card-surface relative overflow-hidden rounded-3xl p-6 sm:p-10">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-fresh/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#0b6b58]">100% Free</span>
                <span className="rounded-full bg-section-tint px-3 py-1 text-xs font-medium text-body">Featured tool · Free account</span>
              </div>
              <h2 id="featured-title" className="mt-4 font-display text-3xl font-semibold text-fg sm:text-4xl">
                LARA ContainerIQ
              </h2>
              <p className="mt-1 font-display text-lg text-accent">Smarter Loading. Better Utilization.</p>
              <p className="mt-4 max-w-xl text-lg text-body">Calculate cargo volume, visualize container loading, and analyze freight weight distribution — all in one free tool.</p>
              <ul className="mt-6 grid gap-3 sm:grid-cols-3">
                {[
                  { icon: Calculator, label: "Cargo fit & CBM calculator" },
                  { icon: LayoutGrid, label: "Interactive 3D loading planner" },
                  { icon: Scale, label: "Weight distribution check" },
                ].map((f) => (
                  <li key={f.label} className="flex items-center gap-2 text-sm text-fg">
                    <f.icon aria-hidden className="size-5 shrink-0 text-electric" /> {f.label}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm text-muted">Standard dry, High Cube, Open Top and Flat Rack containers, including out-of-gauge cargo, with a step-by-step loading guide for each.</p>
              <div className="mt-8">
                <ButtonLink href={CONTAINER_IQ_PATH} size="lg" arrow>
                  Launch ContainerIQ
                </ButtonLink>
              </div>
            </div>
            <div className="lg:col-span-5">
              <ContainerGraphic className="w-full" />
              <p className="mt-2 text-center text-xs text-muted">Illustration. Your real plan is calculated from your cargo.</p>
            </div>
          </div>
        </Reveal>
      </Section>

      <Section labelledBy="qsr-card-title" className="pb-0 sm:pb-0">
        <Reveal className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#081427] via-[#0d2150] to-[#23317a] p-6 text-white sm:p-10">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-fresh/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#7ff0d8]">Free to Explore</span>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/80">Restaurant &amp; QSR Intelligence · No sign-up</span>
              </div>
              <h2 id="qsr-card-title" className="mt-4 font-display text-3xl font-semibold sm:text-4xl">
                LARA QSR Compass
              </h2>
              <p className="mt-1 font-display text-lg text-aqua">Know Where. Know Why. Know What It Takes.</p>
              <p className="mt-4 max-w-xl text-lg text-white/80">Discover promising restaurant locations, compare outlet formats, calculate financial feasibility, and build a smarter customer acquisition plan.</p>
              <ul className="mt-6 grid gap-3 sm:grid-cols-3">
                {[
                  { icon: Store, label: "Outlet format comparison" },
                  { icon: MapPinned, label: "Weighted site scoring" },
                  { icon: ShieldAlert, label: "Break-even & No-Go checks" },
                ].map((f) => (
                  <li key={f.label} className="flex items-center gap-2 text-sm text-white/90">
                    <f.icon aria-hidden className="size-5 shrink-0 text-aqua" /> {f.label}
                  </li>
                ))}
              </ul>
              <div className="mt-8">
                <ButtonLink href={QSR_COMPASS_PATH} size="lg" arrow>
                  Launch QSR Compass
                </ButtonLink>
              </div>
            </div>
            <div className="lg:col-span-5">
              <CompassGraphic className="w-full" />
              <p className="mt-2 text-center text-xs text-white/50">Illustration. Your report is calculated from your own inputs.</p>
            </div>
          </div>
        </Reveal>
      </Section>

      <Section id="tools" labelledBy="tools-title">
        <SectionHeader
          id="tools-title"
          eyebrow="AI writing & growth tools"
          title={
            <>
              Five AI tools. <span className="text-gradient">Same free account.</span>
            </>
          }
          description="Each tool works right on its page in the AI Lab. Write a short brief and get ready-to-use options you can copy straight away."
          className="mb-12"
        />
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {aiTools.map((t, i) => (
            <Reveal as="li" key={t.slug} delay={(i % 3) * 0.06}>
              <ToolCard tool={t} />
            </Reveal>
          ))}
        </ul>
      </Section>

      <Section theme="sky" labelledBy="how-tools-title">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SectionHeader id="how-tools-title" eyebrow="How it works" title="From sign-up to copy in three steps" />
            <div className="mt-8 flex items-start gap-3 rounded-2xl border border-line bg-white p-5 text-sm text-body">
              <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-electric" />
              <p>
                Free with a fair daily limit per account. The AI tools run on Google Gemini&apos;s free tier, where Google may use inputs to improve its products, so
                don&apos;t enter personal or confidential information. We don&apos;t store your tool inputs or results.
              </p>
            </div>
          </div>
          <ol className="grid gap-4 sm:grid-cols-3 lg:col-span-7">
            {steps.map((s, i) => (
              <Reveal as="li" key={s.title} delay={i * 0.06} className="card-surface rounded-2xl p-6">
                <s.icon aria-hidden className="size-6 text-electric" />
                <h3 className="mt-4 font-semibold text-fg">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-body">{s.body}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </Section>

      <CtaBand
        title="Want AI built around your business?"
        body="These free tools are a small taste. We design custom AI assistants and automations that fit your workflows, data and brand."
        primaryLabel="Talk to us"
        primaryHref="/contact?service=AI%20%26%20Automation"
        photo="people-team"
      />

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "LARA AI Lab",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "LARA ContainerIQ", url: absoluteUrl(CONTAINER_IQ_PATH) },
            { "@type": "ListItem", position: 2, name: "LARA QSR Compass", url: absoluteUrl(QSR_COMPASS_PATH) },
            ...aiTools.map((t, i) => ({ "@type": "ListItem", position: i + 3, name: t.name, url: absoluteUrl(toolPath(t.slug)) })),
          ],
          publisher: orgRef(),
        }}
      />
    </>
  );
}
