"use client";

import { useMemo, useState } from "react";
import { Columns3 } from "lucide-react";
import { draftWithMapping, findHeader, inferMapping, MAPPABLE, type Field, type ImportDraft } from "@/lib/container-iq/import/extract";
import type { Table } from "@/lib/container-iq/import/readers";

const select = "w-full min-w-[8.5rem] rounded-md border border-line-strong bg-white px-1.5 py-1 text-[11px] text-fg";

/** Pick the most likely table and header row to start from. */
function initialFor(tables: Table[]) {
  const ti = tables.reduce((best, t, i) => (t.rows.length > (tables[best]?.rows.length ?? 0) ? i : best), 0);
  const rows = tables[ti]?.rows ?? [];
  const h = findHeader(rows);
  const hr = h ? h.index + h.span - 1 : rows.findIndex((r) => r.filter(Boolean).length >= 2);
  return { ti, hr };
}

/**
 * Match columns by hand: for any table layout the automatic reader doesn't
 * recognise, the visitor says which column holds what, and it's read exactly
 * that way (still in the browser).
 */
export function ColumnMapper({ tables, text, onDraft, onCancel }: { tables: Table[]; text: string; onDraft: (d: ImportDraft) => void; onCancel: () => void }) {
  const start = useMemo(() => initialFor(tables), [tables]);
  const [ti, setTi] = useState(start.ti);
  const [hr, setHr] = useState(start.hr);
  const table = tables[ti] ?? tables[0]!;
  const [mapping, setMapping] = useState<(Field | null)[]>(() => inferMapping(table, start.hr));
  const [error, setError] = useState("");
  const width = Math.max(mapping.length, ...table.rows.slice(Math.max(0, hr), hr + 31).map((r) => r.length));
  const sample = table.rows.slice(hr + 1).filter((r) => r.some(Boolean)).slice(0, 4);

  const choose = (nextTi: number, nextHr: number) => {
    setTi(nextTi);
    setHr(nextHr);
    setMapping(inferMapping(tables[nextTi] ?? table, nextHr));
    setError("");
  };
  const apply = () => {
    const d = draftWithMapping(table, hr, mapping, text);
    if (!d) return setError("No cargo lines were found with these columns. Choose at least a size column or a weight column, and check the header row.");
    onDraft(d);
  };

  return (
    <section aria-labelledby="ciq-map-title" className="rounded-xl border border-electric/40 bg-electric/[0.03] p-4">
      <h3 id="ciq-map-title" className="flex items-center gap-2 font-display text-base font-semibold text-fg">
        <Columns3 aria-hidden className="size-4 text-electric" /> Match the columns
      </h3>
      <p className="mt-0.5 text-xs text-muted">Tell us what each column holds — choose at least the description, quantity, and the size or weight columns. Everything stays in your browser.</p>

      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-body">
        {tables.length > 1 && (
          <label className="flex items-center gap-1.5">
            Table
            <select value={ti} onChange={(e) => choose(Number(e.target.value), initialFor([tables[Number(e.target.value)]!]).hr)} className="rounded-lg border border-line-strong bg-white px-2 py-1.5 text-xs">
              {tables.map((t, i) => (
                <option key={i} value={i}>
                  {t.name} ({t.rows.length} rows)
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-1.5">
          Header row
          <select value={hr} onChange={(e) => choose(ti, Number(e.target.value))} className="max-w-[18rem] rounded-lg border border-line-strong bg-white px-2 py-1.5 text-xs">
            <option value={-1}>No header row (data starts on row 1)</option>
            {table.rows.slice(0, 40).map((r, i) => (
              <option key={i} value={i}>
                {i + 1}: {r.filter(Boolean).join(" · ").slice(0, 60) || "(empty)"}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-white">
        <table className="text-left text-[11px]">
          <thead className="bg-section-tint">
            <tr>
              {Array.from({ length: width }, (_, c) => (
                <th key={c} className="px-2 py-1.5 align-top font-normal">
                  <span className="mb-1 block max-w-[11rem] truncate font-semibold text-fg" title={(hr >= 0 && table.rows[hr]?.[c]) || ""}>
                    {(hr >= 0 && table.rows[hr]?.[c]) || `Column ${c + 1}`}
                  </span>
                  <select
                    aria-label={`What column ${c + 1} holds`}
                    value={mapping[c] ?? ""}
                    onChange={(e) => {
                      const next = [...mapping];
                      while (next.length < width) next.push(null);
                      next[c] = (e.target.value || null) as Field | null;
                      setMapping(next);
                      setError("");
                    }}
                    className={select}
                  >
                    <option value="">— Ignore —</option>
                    {MAPPABLE.map((m) => (
                      <option key={m.field} value={m.field}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-body">
            {sample.map((r, i) => (
              <tr key={i}>
                {Array.from({ length: width }, (_, c) => (
                  <td key={c} className="max-w-[11rem] truncate px-2 py-1" title={r[c] ?? ""}>
                    {r[c] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={apply} className="rounded-full bg-electric px-4 py-2 text-xs font-semibold text-white hover:bg-electric-deep">
          Read with these columns
        </button>
        <button type="button" onClick={onCancel} className="rounded-full px-3 py-2 text-xs font-semibold text-muted hover:text-fg">
          Back
        </button>
      </div>
    </section>
  );
}
