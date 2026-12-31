import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Note } from "@/components/admin/ui";
import { ArchiveForm, ClientForm } from "@/components/accounts/ClientForms";
import { DocList, PageHead, Pager, pill } from "@/components/accounts/parts";
import { countryChoices } from "@/lib/accounts/countries";
import { stateLabel } from "@/lib/accounts/gst";
import { countryName } from "@/lib/accounts/pdf";
import { getClient, listDocuments } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Client | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const { id } = await params;
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const [client, docs] = await Promise.all([getClient(id), listDocuments({ client: id, page })]);
  if (!client) notFound();
  const write = can(me.role, "accounts:write");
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
      <div className="grid gap-6 lg:grid-cols-2">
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
