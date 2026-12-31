import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Note } from "@/components/admin/ui";
import { ArchiveForm, ClientForm } from "@/components/accounts/ClientForms";
import { DocList, PageHead, Pager, pill } from "@/components/accounts/parts";
import { countryChoices } from "@/lib/accounts/countries";
import { stateLabel } from "@/lib/accounts/gst";
import { countryName } from "@/lib/accounts/pdf";
import { formatMoney, type Currency } from "@/lib/accounts/money";
import { clientCredit, getClient, listDocuments, openInvoices } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Client | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const { id } = await params;
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const [client, docs, open, credit] = await Promise.all([getClient(id), listDocuments({ client: id, page }), openInvoices(id), clientCredit(id)]);
  if (!client) notFound();
  const write = can(me.role, "accounts:write");
  const owed = new Map<Currency, { due: number; late: number }>();
  for (const i of open) {
    const o = owed.get(i.currency) ?? { due: 0, late: 0 };
    owed.set(i.currency, { due: o.due + i.balance, late: o.late + (i.state === "overdue" ? i.balance : 0) });
  }
  const unused = (Object.entries(credit) as [Currency, number][]).filter(([, n]) => n > 0);
  const facts: [string, string | null][] = [
    ["Contact", client.contact_name], ["Email", client.email], ["Phone", client.phone], ["Billing address", [client.address, [client.city, client.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n") || null],
    ["Country", countryName(client.country)], ...(client.country === "IN" ? ([["State", stateLabel(client.state_code)], ["GSTIN", client.gstin]] as [string, string | null][]) : []),
    ["Usual currency", client.currency], ["Payment terms", client.due_days === null ? null : `${client.due_days} days`], ["Private notes", client.notes],
  ];
  return (
    <>
      <PageHead title={client.name} back={{ href: "/admin/accounts/clients", label: "Clients" }}>
        {write && !client.archived && (
          <>
            <Link href={`/admin/accounts/invoices/new?client=${client.id}`} className={pill}>New invoice</Link>
            <Link href={`/admin/accounts/quotes/new?client=${client.id}`} className={pill}>New quote</Link>
          </>
        )}
      </PageHead>
      {client.archived && (
        <div className="mb-5">
          <Note>This client is archived, so they don&apos;t appear when making documents.</Note>
        </div>
      )}
      <Card title="Account" className="mb-6">
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          {(owed.size ? [...owed] : [[client.currency, { due: 0, late: 0 }] as const]).map(([c, o]) => (
            <div key={c}>
              <dt className="text-sm text-muted">Owes us{owed.size > 1 && ` (${c})`}</dt>
              <dd className="font-display text-2xl font-semibold tabular-nums text-fg">{formatMoney(o.due, c)}</dd>
              {o.late > 0 && <dd className="text-xs text-[#a8232a]">{formatMoney(o.late, c)} overdue</dd>}
            </div>
          ))}
          {unused.map(([c, n]) => (
            <div key={c}>
              <dt className="text-sm text-muted">Unused credit</dt>
              <dd className="font-display text-2xl font-semibold tabular-nums text-fg">{formatMoney(n, c)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href={`/admin/accounts/clients/${client.id}/statement`} className={pill}>Statement of account</Link>
          {write && <Link href={`/admin/accounts/payments/new?client=${client.id}`} className={pill}>Record payment</Link>}
          {write && unused.length > 0 && <Link href={`/admin/accounts/payments/refund?client=${client.id}`} className={pill}>Record refund</Link>}
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 font-display text-xl font-semibold text-fg">Documents</h2>
          <DocList rows={docs.rows} empty="Nothing for this client yet." showKind />
          <Pager page={page} more={docs.more} href={(p) => `/admin/accounts/clients/${client.id}?page=${p}`} />
        </section>
        <Card title="Details">
          {write ? (
            <>
              <ClientForm client={client} countries={countryChoices()} />
              <ArchiveForm client={client} />
            </>
          ) : (
            <dl className="grid gap-4 sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="whitespace-pre-line break-words text-sm text-fg">{v || "Not set"}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      </div>
    </>
  );
}
