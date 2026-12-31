import type { Metadata } from "next";
import { Card, Note } from "@/components/admin/ui";
import { PageHead } from "@/components/accounts/parts";
import { BankForm, LogoForm, SettingsForm } from "@/components/accounts/SettingsForms";
import { stateLabel } from "@/lib/accounts/gst";
import { getBank, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Accounts settings | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const Facts = ({ rows }: { rows: [string, string | null | undefined][] }) => (
  <dl className="grid gap-4 sm:grid-cols-2">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt className="text-xs text-muted">{k}</dt>
        <dd className="whitespace-pre-line break-words text-sm text-fg">{v || "Not set"}</dd>
      </div>
    ))}
  </dl>
);

export default async function AccountsSettingsPage() {
  const me = await requireStaff("accounts:read");
  const [s, b] = await Promise.all([getSettings(), getBank()]);
  const write = can(me.role, "accounts:write");
  return (
    <>
      <PageHead title="Accounts settings" />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Company" subtitle="Copied onto each document on the day it's issued. Later changes don't alter it.">
          {write ? (
            <SettingsForm settings={s} />
          ) : (
            <Facts
              rows={[
                ["Legal name", s.legal_name], ["Trade name", s.trade_name], ["Registered address", [s.address, [s.city, s.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n")], ["State", stateLabel(s.state_code)],
                ["Registered for GST", s.gst_registered === null ? null : s.gst_registered ? "Yes" : "No"], ["GSTIN", s.gstin], ["PAN", s.pan], ["LUT number", s.lut_number], ["Email", s.email], ["Phone", s.phone],
                ["Invoice number prefix", s.invoice_prefix || "None"], ["Usual payment terms", s.default_due_days === null ? null : `${s.default_due_days} days`], ["Usual terms", s.default_terms],
              ]}
            />
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Bank details" subtitle="Printed on proformas and invoices.">
            {can(me.role, "accounts:bank") ? (
              <BankForm bank={b} />
            ) : (
              <>
                <Facts rows={[["Name on the account", b.account_name], ["Bank", b.bank_name], ["Account number", b.account_number], ["IFSC", b.ifsc], ["Branch", b.branch], ["SWIFT", b.swift], ["UPI", b.upi]]} />
                <div className="mt-5">
                  <Note>Only an owner can change these.</Note>
                </div>
              </>
            )}
          </Card>
          {write && (
            <Card title="Logo">
              <LogoForm path={s.logo_path} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
