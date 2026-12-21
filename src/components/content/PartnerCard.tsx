import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import type { Partner } from "@/content/partners";

/** A partner's card on the Our Work page; the whole card links to their own website. */
export function PartnerCard({ partner }: { partner: Partner }) {
  const host = new URL(partner.url).host.replace(/^www\./, "");
  return (
    <a
      href={partner.url}
      target="_blank"
      rel="noopener noreferrer"
      className="card-surface group flex h-full flex-col rounded-3xl p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_24px_60px_-28px_rgb(8_20_39/0.45)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent sm:p-8"
    >
      <div className="flex items-start justify-between gap-4">
        {partner.logo ? (
          <Image
            src={partner.logo}
            alt={`${partner.name} logo`}
            width={partner.logoWidth ?? 160}
            height={partner.logoHeight ?? 64}
            sizes="120px"
            className="h-20 w-auto object-contain"
          />
        ) : (
          <span aria-hidden className="flex h-14 min-w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-electric to-aqua px-3 font-display text-lg font-bold tracking-wider text-white">
            {partner.initials ?? partner.name.slice(0, 2).toUpperCase()}
          </span>
        )}
        {partner.sector && <span className="rounded-full bg-section-tint px-3 py-1 text-xs font-semibold text-body">{partner.sector}</span>}
      </div>
      <h3 className="mt-6 font-display text-2xl font-semibold text-fg">{partner.name}</h3>
      {partner.tagline && <p className="mt-1 text-sm font-semibold uppercase tracking-wider text-accent">{partner.tagline}</p>}
      <p className="mt-4 leading-relaxed text-body">{partner.description}</p>
      {partner.services && partner.services.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-2" aria-label={`${partner.name} services`}>
          {partner.services.map((s) => (
            <li key={s} className="rounded-full border border-line px-3 py-1 text-xs text-body">
              {s}
            </li>
          ))}
        </ul>
      )}
      <span className="mt-auto inline-flex items-center gap-1.5 pt-7 text-sm font-semibold text-accent">
        Visit {host}
        <ArrowUpRight aria-hidden className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        <span className="sr-only">(opens in a new tab)</span>
      </span>
    </a>
  );
}
