import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Info, Minus } from "lucide-react";
import type { CountRow, Kpi, RangeKey } from "@/lib/server/insights/compute";
import { RANGES } from "@/lib/server/insights/compute";
import { cn } from "@/lib/utils";
import { VIZ, fmtInt, fmtPct, fmtUsd } from "./format";

export function Card({ title, subtitle, action, children, className }: { title?: string; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-white p-5 shadow-[0_12px_40px_-30px_rgb(8_20_39/0.35)] sm:p-6", className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="font-display text-lg font-semibold text-fg">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function SectionTitle({ id, children, note }: { id: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="mb-4 mt-12 first:mt-0">
      <h2 id={id} className="font-display text-xl font-semibold text-fg sm:text-2xl">
        {children}
      </h2>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
    </div>
  );
}

export function Note({ tone = "info", children }: { tone?: "info" | "warning"; children: ReactNode }) {
  const Icon = tone === "warning" ? AlertTriangle : Info;
  return (
    <p className={cn("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm text-fg", tone === "warning" ? "border-[#fab219]/50 bg-[#fab219]/10" : "border-accent/25 bg-accent/[0.06]")}>
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone === "warning" ? "text-[#a86a00]" : "text-accent")} />
      <span>{children}</span>
    </p>
  );
}

const formatKpi = (k: Pick<Kpi, "format">, v: number) => (k.format === "pct" ? fmtPct(v) : k.format === "usd" ? fmtUsd(v) : fmtInt(v));

/** Stat tile: label, value, change vs the previous equal period. */
export function StatTile({ kpi, periodLabel, upIsGood = true }: { kpi: Kpi; periodLabel: string; upIsGood?: boolean | null }) {
  const { value, previous } = kpi;
  const hasDelta = previous !== undefined;
  const diff = hasDelta ? value - previous : 0;
  const dir = !hasDelta || Math.abs(diff) < 1e-9 ? 0 : diff > 0 ? 1 : -1;
  const good = upIsGood === null || dir === 0 ? null : (dir > 0) === upIsGood;
  const Icon = dir > 0 ? ArrowUpRight : dir < 0 ? ArrowDownRight : Minus;
  const deltaText = kpi.format === "pct" ? `${diff >= 0 ? "+" : "−"}${Math.abs(diff * 100).toFixed(0)} pts` : `${diff >= 0 ? "+" : "−"}${formatKpi(kpi, Math.abs(diff))}`;
  return (
    <div className="rounded-2xl border border-line bg-white p-4 sm:p-5" title={kpi.hint}>
      <p className="text-sm text-muted">{kpi.label}</p>
      <p className="mt-1.5 font-display text-3xl font-semibold text-fg">{formatKpi(kpi, value)}</p>
      {hasDelta ? (
        <>
          <p className="mt-1.5 flex items-center gap-1 text-xs font-medium" style={{ color: good === null ? undefined : good ? VIZ.good : VIZ.bad }}>
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className={good === null ? "text-muted" : undefined}>{dir === 0 ? "No change" : deltaText}</span>
          </p>
          <p className="text-[11px] text-muted">vs previous {periodLabel}</p>
        </>
      ) : (
        <p className="mt-1.5 text-xs text-muted">{kpi.hint}</p>
      )}
    </div>
  );
}

/**
 * Ranked bar list (one hue): name, bar, figure per row, plus optional extra
 * columns. Every value is printed, so nothing depends on hover.
 */
export function BarList({ rows, empty = "No data yet for this period.", extras = [], valueLabel = "Count" }: { rows: CountRow[]; empty?: string; extras?: { key: string; label: string; format?: (n: number) => string }[]; valueLabel?: string }) {
  if (!rows.length) return <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <table className="w-full text-sm">
      <thead className="sr-only">
        <tr>
          <th>Name</th>
          <th>{valueLabel}</th>
          {extras.map((e) => (
            <th key={e.key}>{e.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="align-middle">
            <td className="w-[45%] py-1.5 pr-3">
              <span className="block truncate text-fg" title={r.label}>
                {r.label}
              </span>
              <span aria-hidden className="mt-1 block h-1.5 rounded-full" style={{ background: VIZ.track }}>
                <span className="block h-1.5 rounded-full" style={{ width: r.count > 0 ? `${Math.max(2, (r.count / max) * 100)}%` : 0, background: VIZ.bar }} />
              </span>
            </td>
            <td className="py-1.5 text-right font-semibold tabular-nums text-fg">{fmtInt(r.count)}</td>
            {extras.map((e) => (
              <td key={e.key} className="py-1.5 pl-4 text-right tabular-nums text-muted">
                {e.format ? e.format(Number(r[e.key] ?? 0)) : fmtInt(Number(r[e.key] ?? 0))}
                <span className="sr-only"> {e.label}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {extras.length > 0 && (
        <tfoot>
          <tr>
            <td />
            <td className="pt-2 text-right text-[11px] uppercase tracking-wider text-muted">{valueLabel}</td>
            {extras.map((e) => (
              <td key={e.key} className="pl-4 pt-2 text-right text-[11px] uppercase tracking-wider text-muted">
                {e.label}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/** Usage against a limit: blue on a lighter blue track; amber with a warning label past 80%. */
export function Meter({ label, value, max, format = fmtInt }: { label: string; value: number; max: number; format?: (n: number) => string }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  const high = ratio >= 0.8;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-fg">{label}</span>
        <span className="tabular-nums text-muted">
          <strong className="text-fg">{format(value)}</strong> / {format(max)}
        </span>
      </div>
      <div className="mt-1.5 h-2.5 rounded-full" style={{ background: VIZ.track }} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
        <div className="h-2.5 rounded-full" style={{ width: `${Math.max(ratio > 0 ? 2 : 0, ratio * 100)}%`, background: high ? VIZ.warning : VIZ.bar }} />
      </div>
      {high && (
        <p className="mt-1 flex items-center gap-1 text-xs text-[#a86a00]">
          <AlertTriangle aria-hidden className="size-3.5" /> {ratio >= 1 ? "Limit reached for today" : "Close to today's limit"}
        </p>
      )}
    </div>
  );
}

/** One whole split into a few parts (e.g. sign-up method), with a names-only legend. */
export function SegmentedBar({ rows, colors = VIZ.series }: { rows: CountRow[]; colors?: readonly string[] }) {
  const total = rows.reduce((n, r) => n + r.count, 0);
  if (!total) return <p className="text-sm text-muted">No sign-ups yet for this period.</p>;
  return (
    <div>
      <div className="flex h-7 gap-[2px] overflow-hidden rounded" role="img" aria-label={rows.map((r) => `${r.label}: ${r.count} (${fmtPct(r.count / total)})`).join(", ")}>
        {rows.map((r, i) =>
          r.count ? (
            <div key={r.label} className="flex items-center rounded px-2 text-xs font-semibold text-white" style={{ width: `${(r.count / total) * 100}%`, background: colors[i % colors.length] }} title={`${r.label}: ${r.count}`}>
              {r.count / total >= 0.15 ? fmtPct(r.count / total) : ""}
            </div>
          ) : null,
        )}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-body">
        {rows.map((r, i) => (
          <li key={r.label} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: colors[i % colors.length] }} />
            {r.label} <span className="tabular-nums text-muted">({fmtInt(r.count)})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Date-range presets: one row above everything they scope. */
export function RangeTabs({ current, basePath = "/admin" }: { current: RangeKey; basePath?: string }) {
  return (
    <nav aria-label="Date range" className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-white p-1">
      {(Object.keys(RANGES) as RangeKey[]).map((k) => (
        <Link
          key={k}
          href={`${basePath}?range=${k}`}
          aria-current={current === k ? "page" : undefined}
          className={cn("rounded-full px-3.5 py-1.5 text-sm transition-colors", current === k ? "bg-ink font-semibold text-white" : "text-body hover:bg-section-tint")}
        >
          {RANGES[k].label.replace("Last ", "")}
        </Link>
      ))}
    </nav>
  );
}
