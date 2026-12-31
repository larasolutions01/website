import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { DocList, PageHead, Pager, pill } from "@/components/accounts/parts";
import { KINDS, kindFromSlug, STATE_LABEL } from "@/lib/accounts/types";
import { FILTERS_FOR, listDocuments, type DocFilter } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Accounts | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function DocumentsPage({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const kind = kindFromSlug((await params).kind);
  if (!kind) notFound();
  const sp = await searchParams;
  const q = sp.q ?? "";
  const filter = FILTERS_FOR[kind].find((f) => f === sp.status);
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const { rows, more } = await listDocuments({ kind, filter, q, page });
  const info = KINDS[kind];
  const base = `/admin/accounts/${info.slug}`;
  const href = (o: { status?: DocFilter; page?: number }) => {
    const s = new URLSearchParams({ ...(o.status ? { status: o.status } : {}), ...(q ? { q } : {}), ...(o.page && o.page > 1 ? { page: String(o.page) } : {}) }).toString();
    return s ? `${base}?${s}` : base;
  };
  const label = (f: DocFilter) => (f === "unpaid" ? "Unpaid" : STATE_LABEL[f]);
  return (
    <>
      <PageHead title={info.many}>
        {can(me.role, "accounts:write") && kind !== "credit_note" && (
          <ButtonLink href={`${base}/new`} size="sm">
            <Plus aria-hidden className="size-4" /> New {info.one.toLowerCase()}
          </ButtonLink>
        )}
      </PageHead>
      <form action={base} role="search" className="mb-3 flex gap-2 sm:max-w-md">
        {filter && <input type="hidden" name="status" value={filter} />}
        <input type="search" name="q" defaultValue={q} aria-label="Search by number or client" placeholder="Number or client" className="min-h-10 min-w-0 flex-1 rounded-full border border-line-strong bg-white px-4 text-sm text-fg" />
        <button type="submit" className={pill}>Search</button>
      </form>
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...FILTERS_FOR[kind]].map((f) => (
          <Link key={f ?? "all"} href={href({ status: f })} aria-current={filter === f ? "page" : undefined} className={cn("rounded-full border px-3.5 py-2 text-sm", filter === f ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric")}>
            {f ? label(f) : "All"}
          </Link>
        ))}
      </nav>
      <DocList rows={rows} empty={q || filter ? "Nothing matches." : kind === "credit_note" ? "No credit notes yet. To make one, open the invoice it's for." : `No ${info.many.toLowerCase()} yet.`} />
      <Pager page={page} more={more} href={(p) => href({ status: filter, page: p })} />
    </>
  );
}
