"use client";

import { useMemo, useState } from "react";
import type { InsightMeta } from "@/lib/content";
import { ExpandingSearch } from "@/components/ui/ExpandingSearch";
import { PillGroup } from "@/components/ui/PillGroup";
import { InsightCard } from "./Cards";

export function InsightsExplorer({ articles, categories }: { articles: InsightMeta[]; categories: readonly string[] }) {
  const [category, setCategory] = useState<string>("All");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      if (category !== "All" && a.category !== category) return false;
      if (!q) return true;
      return [a.title, a.description, a.category, ...a.tags].join(" ").toLowerCase().includes(q);
    });
  }, [articles, category, query]);

  const featured = category === "All" && !query ? filtered.find((a) => a.featured) : undefined;
  const rest = featured ? filtered.filter((a) => a.slug !== featured.slug) : filtered;

  return (
    <div>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <PillGroup
          label="Filter by category"
          options={["All", ...categories].map((c) => ({ value: c, label: c }))}
          value={category}
          onChange={setCategory}
          className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
          itemClassName="border border-line-strong px-3.5 py-1.5 text-sm"
          activePillClassName="bg-accent/15 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_60%,transparent)]"
        />
        <ExpandingSearch id="insight-search" label="Search insights" placeholder="Search articles…" value={query} onChange={setQuery} className="w-full lg:max-w-xs" />
      </div>

      <p className="sr-only" aria-live="polite">
        {filtered.length} article{filtered.length === 1 ? "" : "s"} found
      </p>

      {featured && (
        <div className="mt-10">
          <InsightCard article={featured} featured />
        </div>
      )}

      {rest.length > 0 ? (
        <ul className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {rest.map((a) => (
            <li key={a.slug}>
              <InsightCard article={a} />
            </li>
          ))}
        </ul>
      ) : (
        !featured && (
          <div className="mt-10 rounded-3xl border border-dashed border-line-strong p-12 text-center">
            <p className="font-display text-lg text-fg">{query ? "No articles match your search." : "New articles in this category are coming soon."}</p>
            <p className="mt-2 text-sm text-muted">{query ? "Try a different keyword or category." : "Subscribe below to be notified when they’re published."}</p>
          </div>
        )
      )}
    </div>
  );
}
