"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AiToolRunner } from "@/components/ai-tools/AiToolRunner";
import { ToolCard, ToolIcon } from "@/components/ai-tools/ToolCard";
import { aiTools, getTool } from "@/lib/ai-tools/registry";
import { laraAiPath } from "@/lib/lara-ai/config";

/** One tool inside LARA AI: header, the form + results, and the other tools. */
export function ToolWorkspace({ slug }: { slug: string }) {
  const tool = getTool(slug);
  if (!tool) return null;
  const others = aiTools.filter((t) => t.slug !== tool.slug);

  return (
    <div>
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href={laraAiPath()} className="hover:text-fg">
              LARA AI
            </Link>
          </li>
          <li aria-hidden>
            <ChevronRight className="size-3.5" />
          </li>
          <li aria-current="page" className="text-fg">
            {tool.name}
          </li>
        </ol>
      </nav>
      <div className="mt-5 flex items-start gap-4">
        <ToolIcon name={tool.icon} className="size-14" />
        <div>
          <h1 className="font-display text-3xl font-semibold text-fg sm:text-4xl">{tool.name}</h1>
          <p className="mt-2 max-w-2xl text-body">{tool.description}</p>
        </div>
      </div>

      <div className="mt-8">
        <AiToolRunner tool={tool} />
      </div>

      <section className="mt-14" aria-labelledby="more-tools">
        <h2 id="more-tools" className="font-display text-xl font-semibold text-fg">
          More tools
        </h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {others.map((t) => (
            <ToolCard key={t.slug} tool={t} compact href={laraAiPath(t.slug)} />
          ))}
        </div>
      </section>
    </div>
  );
}
