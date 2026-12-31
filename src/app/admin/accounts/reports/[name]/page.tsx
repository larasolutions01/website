import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { ReportTable } from "@/components/accounts/expense-parts";
import { PageHead, PeriodPicker, pill } from "@/components/accounts/parts";
import { periodQuery, readPeriod } from "@/lib/accounts/periods";
import { isReport, REPORTS } from "@/lib/accounts/reports";
import { fmtDate, todayIst } from "@/lib/accounts/types";
import { loadReport } from "@/lib/server/accounts/reports";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Report | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ReportPage({ params, searchParams }: { params: Promise<{ name: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:read");
  const { name } = await params;
  if (!isReport(name)) notFound();
  const { title, dated } = REPORTS[name];
  const period = readPeriod(await searchParams);
  const report = await loadReport(name, period);
  const base = `/admin/accounts/reports/${name}`;
  return (
    <>
      <PageHead title={title} back={{ href: "/admin/accounts/reports", label: "Reports" }}>
        {report.tables.length > 0 && (
          <a href={`${base}/csv${dated ? `?${periodQuery(period)}` : ""}`} className={pill}>
            <Download aria-hidden className="size-4" /> Download CSV
          </a>
        )}
      </PageHead>
      {dated && <PeriodPicker action={base} period={period} />}
      <div className="mb-6 max-w-3xl space-y-1 text-sm text-body">
        <p className="font-semibold text-fg">{dated ? period.label : fmtDate(todayIst())}</p>
        {report.notes.map((n) => <p key={n}>{n}</p>)}
      </div>
      {report.tables.map((t) => <ReportTable key={t.title} table={t} />)}
    </>
  );
}
