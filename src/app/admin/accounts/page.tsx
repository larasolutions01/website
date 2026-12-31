import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, CircleCheck, Plus } from "lucide-react";
import { Card, Note } from "@/components/admin/ui";
import { fmtIst } from "@/components/admin/format";
import { ButtonLink } from "@/components/ui/Button";
import { DocList, PageHead, pill } from "@/components/accounts/parts";
import { emailFrom } from "@/lib/server/accounts/email";
import { getBank, getSettings, listDocuments, listNotices } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";
import { dismissNotice } from "./actions";

export const metadata: Metadata = { title: { absolute: "Accounts | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const me = await requireStaff("accounts:read");
  const write = can(me.role, "accounts:write");
  const [settings, bank, latest, drafts, overdue, notices] = await Promise.all([
    getSettings(),
    getBank(),
    listDocuments({ limit: 8 }),
    listDocuments({ filter: "draft", limit: 5 }),
    listDocuments({ kind: "invoice", filter: "overdue", limit: 5 }),
    can(me.role, "accounts:bank") ? listNotices(me.userId) : [],
  ]);
  const setup: { label: string; set: boolean; needed: boolean }[] = [
    { label: "Legal name", set: Boolean(settings.legal_name), needed: true },
    { label: "Registered address", set: Boolean(settings.address), needed: true },
    { label: "State", set: Boolean(settings.state_code), needed: true },
    { label: settings.gst_registered === false ? "GST registration" : "GST registration and GSTIN", set: settings.gst_registered === false || Boolean(settings.gst_registered && settings.gstin), needed: true },
    { label: "Bank details", set: Boolean(bank.account_number || bank.upi), needed: false },
    { label: "Logo", set: Boolean(settings.logo_path), needed: false },
    { label: "Saved services with SAC and GST rate", set: settings.services?.length > 0, needed: false },
    { label: "Sending email", set: Boolean(emailFrom()), needed: false },
  ];
  const blocked = setup.some((s) => s.needed && !s.set);

  return (
    <>
      <PageHead title="Accounts">
        {write && (
          <>
            <ButtonLink href="/admin/accounts/invoices/new" size="sm">
              <Plus aria-hidden className="size-4" /> New invoice
            </ButtonLink>
            <Link href="/admin/accounts/quotes/new" className={pill}>New quote</Link>
            <Link href="/admin/accounts/clients/new" className={pill}>New client</Link>
          </>
        )}
      </PageHead>

      {notices.length > 0 && (
        <ul className="mb-6 space-y-3">
          {notices.map((n) => (
            <li key={n.id}>
              <Note tone="warning">
                {n.message} <span className="text-muted">({fmtIst(n.created_at)})</span>
              </Note>
              <form action={dismissNotice} className="mt-1.5">
                <input type="hidden" name="notice" value={n.id} />
                <button type="submit" className="min-h-10 px-1 text-sm font-medium text-accent hover:underline">I&apos;ve seen this</button>
              </form>
            </li>
          ))}
        </ul>
      )}

      {setup.some((s) => !s.set) && (
        <Card title="Set up" subtitle={blocked ? "Documents can't be issued until the items marked needed are filled in." : "Ready to issue. These are still not set."} className="mb-6">
          <ul className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
            {setup.map((s) => (
              <li key={s.label} className="flex items-center gap-2.5">
                {s.set ? <CircleCheck aria-hidden className="size-4 shrink-0 text-success" /> : <CircleAlert aria-hidden className="size-4 shrink-0 text-[#a86a00]" />}
                <span className="text-fg">{s.label}</span>
                <span className="text-muted">{s.set ? "Set" : s.needed ? "Not set (needed)" : "Not set"}</span>
              </li>
            ))}
          </ul>
          <Link href="/admin/accounts/settings" className={`${pill} mt-5`}>{write ? "Open settings" : "See settings"}</Link>
        </Card>
      )}

      {overdue.rows.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-display text-xl font-semibold text-fg">Past their due date</h2>
          <DocList rows={overdue.rows} empty="" />
          <Link href="/admin/accounts/invoices?status=overdue" className="mt-2 inline-block text-sm text-accent hover:underline">All overdue invoices</Link>
        </section>
      )}
      {drafts.rows.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-display text-xl font-semibold text-fg">Drafts to finish</h2>
          <DocList rows={drafts.rows} empty="" showKind />
        </section>
      )}
      <section>
        <h2 className="mb-3 font-display text-xl font-semibold text-fg">Latest</h2>
        <DocList rows={latest.rows} empty="Nothing yet. Your quotes and invoices will appear here." showKind />
      </section>
    </>
  );
}
