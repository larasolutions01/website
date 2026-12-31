import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/accounts/parts";
import { REPORTS } from "@/lib/accounts/reports";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Reports | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  await requireStaff("accounts:read");
  return (
    <>
      <PageHead title="Reports" />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(REPORTS).map(([name, r]) => (
          <li key={name}>
            <Link href={`/admin/accounts/reports/${name}`} className="block h-full rounded-2xl border border-line bg-white p-5 hover:border-accent">
              <span className="font-display text-lg font-semibold text-fg">{r.title}</span>
              <span className="mt-1 block text-sm text-body">{r.about}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-6 max-w-2xl text-sm text-muted">Each one can be downloaded as a CSV file, which opens in Excel. These don&apos;t replace Tally or your CA&apos;s final figures.</p>
    </>
  );
}
