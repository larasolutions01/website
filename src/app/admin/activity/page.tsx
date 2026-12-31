import type { Metadata } from "next";
import Link from "next/link";
import { History } from "lucide-react";
import { fmtIst } from "@/components/admin/format";
import { requireStaff } from "@/lib/server/staff/access";
import { ACTIVITY_PAGE, describeActivity, listActivity } from "@/lib/server/staff/directory";

export const metadata: Metadata = { title: { absolute: "Activity | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("staff");
  const raw = Number((await searchParams).before);
  const before = Number.isSafeInteger(raw) && raw > 0 ? raw : undefined;
  const rows = await listActivity(before);
  const shown = rows.slice(0, ACTIVITY_PAGE);

  return (
    <>
      <h1 className="flex items-center gap-3 font-display text-3xl font-semibold text-fg">
        <History aria-hidden className="size-7 text-accent" /> Activity
      </h1>
      <p className="mt-1 text-sm text-muted">Who did what, and when (India time). Entries can&apos;t be edited or deleted.</p>

      {shown.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line-strong bg-white p-10 text-center text-body">Nothing here yet.</p>
      ) : (
        <ol className="mt-6 divide-y divide-line rounded-2xl border border-line bg-white">
          {shown.map((a) => (
            <li key={a.id} className="grid gap-x-6 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[11rem_11rem_minmax(0,1fr)] sm:px-5">
              <time dateTime={a.created_at} className="text-muted">
                {fmtIst(a.created_at)}
              </time>
              <span className="font-medium text-fg">
                {a.actor_name ?? "Not signed in"}
                {a.actor_role && <span className="font-normal capitalize text-muted"> · {a.actor_role}</span>}
              </span>
              <span className="min-w-0 break-words text-body">
                {describeActivity(a)}
                {a.ip && <span className="text-xs text-muted"> · from {a.ip}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {rows.length > ACTIVITY_PAGE && (
        <Link href={`/admin/activity?before=${shown[shown.length - 1]!.id}`} className="mt-5 inline-flex rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-medium text-fg hover:border-accent">
          Older entries
        </Link>
      )}
    </>
  );
}
