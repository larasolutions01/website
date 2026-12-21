import { notFound } from "next/navigation";
import { CheckCircle2, PenLine, Sparkles } from "lucide-react";
import { aiTools, getTool, toolPath } from "@/lib/ai-tools/registry";
import { AI_LAB_PATH } from "@/content/tools";
import { ToolCard, ToolIcon } from "@/components/ai-tools/ToolCard";
import { PageHero } from "@/components/ui/PageHero";
import { JsonLd, Section, SectionHeader } from "@/components/ui/Section";
import { ButtonLink } from "@/components/ui/Button";
import { LabToolRunner } from "@/components/ai-lab/LabGate";
import { CtaBand } from "@/components/content/CtaBand";
import { absoluteUrl, orgRef, pageMetadata } from "@/lib/seo";

export function generateStaticParams() {
  return aiTools.map((t) => ({ tool: t.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ tool: string }> }) {
  const { tool: slug } = await params;
  const t = getTool(slug);
  if (!t) return {};
  return pageMetadata({ title: t.seo.title, description: t.seo.description, path: toolPath(t.slug) });
}

/**
 * Public showcase for one tool (indexable). The tool itself runs inside
 * the AI Lab, right on this page, after signing in with the free AI Lab account.
 */
export default async function AiToolPage({ params }: { params: Promise<{ tool: string }> }) {
  const { tool: slug } = await params;
  const tool = getTool(slug);
  if (!tool) notFound();
  const others = aiTools.filter((t) => t.slug !== tool.slug);

  return (
    <>
      <PageHero
        eyebrow="LARA AI Lab · Free AI tool"
        title={tool.name}
        intro={tool.description}
        crumbs={[
          { name: "Home", path: "/" },
          { name: "AI Lab", path: AI_LAB_PATH },
          { name: tool.name, path: toolPath(tool.slug) },
        ]}
        aside={
          <div className="hidden justify-end lg:flex">
            <ToolIcon name={tool.icon} className="size-28 rounded-[2rem] [&>svg]:size-12" />
          </div>
        }
      >
        <div className="mt-8">
          <ButtonLink href="#tool" size="lg" arrow>
            Start now
          </ButtonLink>
          <p className="mt-3 text-sm text-white/70">Free with your AI Lab account · works right here</p>
        </div>
      </PageHero>

      <section id="tool" aria-label={tool.name} className="section-theme theme-light scroll-mt-28 bg-[#f3f6fc] py-10 sm:py-14">
        <div className="container-x">
          <LabToolRunner slug={tool.slug} />
        </div>
      </section>

      <Section labelledBy={`${tool.slug}-how`} className="pt-12 sm:pt-16">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card-surface rounded-3xl p-7 sm:p-9">
            <PenLine aria-hidden className="size-6 text-electric" />
            <h2 id={`${tool.slug}-how`} className="mt-4 font-display text-2xl font-semibold text-fg">
              What you tell it
            </h2>
            <ul className="mt-6 space-y-4">
              {tool.fields.map((f) => (
                <li key={f.name} className="flex items-start gap-3">
                  <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-fresh" />
                  <span>
                    <span className="font-semibold text-fg">{f.label}</span>
                    {!f.required && <span className="ml-2 text-xs text-muted">Optional</span>}
                    {(f.hint || f.placeholder) && <span className="mt-0.5 block text-sm text-body">{f.hint ?? f.placeholder}</span>}
                    {f.type === "select" && f.options && <span className="mt-0.5 block text-sm text-muted">{f.options.join(" · ")}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="card-surface flex flex-col rounded-3xl p-7 sm:p-9">
            <Sparkles aria-hidden className="size-6 text-electric" />
            <h2 className="mt-4 font-display text-2xl font-semibold text-fg">What you get</h2>
            <p className="mt-4 text-lg font-semibold text-fg">{tool.returns}</p>
            <p className="mt-2 leading-relaxed text-body">{tool.tagline}</p>
            <ul className="mt-6 space-y-2 text-sm text-body">
              <li>Results in seconds, with a Copy button on every option.</li>
              <li>Not quite right? Press Try again for a fresh set.</li>
              <li>Free with a fair daily limit per account.</li>
            </ul>
            <div className="mt-auto pt-8">
              <ButtonLink href="#tool" arrow>
                Use {tool.name}
              </ButtonLink>
            </div>
          </div>
        </div>
        <p className="mt-6 text-sm text-muted">
          The AI Lab&apos;s AI tools run on Google Gemini&apos;s free tier, where Google may use inputs to improve its products, so please don&apos;t enter personal or confidential
          information. Always review AI-generated text before you use it.
        </p>
      </Section>

      <Section theme="sky" labelledBy="more-tools-title">
        <SectionHeader id="more-tools-title" eyebrow="More free tools" title="More tools in the AI Lab" className="mb-10" />
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {others.map((t) => (
            <li key={t.slug}>
              <ToolCard tool={t} compact />
            </li>
          ))}
        </ul>
      </Section>

      <CtaBand
        title="Need something built for your business?"
        body="We create custom AI tools, assistants and automations around your workflows — with your data, brand voice and approvals built in."
        primaryLabel="Talk to us"
        primaryHref="/contact?service=AI%20%26%20Automation"
        photo="city-dusk"
      />

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: tool.name,
          description: tool.description,
          url: absoluteUrl(toolPath(tool.slug)),
          applicationCategory: "BusinessApplication",
          operatingSystem: "Any (web browser)",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
          provider: orgRef(),
        }}
      />
    </>
  );
}
