import type { Metadata } from "next";
import { ReceiptIndianRupee } from "lucide-react";
import { Note } from "@/components/admin/ui";
import { requireStaff } from "@/lib/server/staff/access";
import { ROLE_INFO } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Accounts | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const me = await requireStaff("accounts:read");
  return (
    <>
      <h1 className="flex items-center gap-3 font-display text-3xl font-semibold text-fg">
        <ReceiptIndianRupee aria-hidden className="size-7 text-accent" /> Accounts
      </h1>
      <p className="mt-1 text-sm text-muted">
        Signed in as {me.name} ({ROLE_INFO[me.role].label}).
      </p>
      <div className="mt-6">
        <Note>Clients, quotes and invoices will appear here in the next stage. This page is already limited to Owner, Accounts and Viewer logins.</Note>
      </div>
    </>
  );
}
