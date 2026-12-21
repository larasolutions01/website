import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ArrowUpRight, FileEdit, LogOut } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { AdminNav } from "@/components/admin/AdminNav";
import { ADMIN_COOKIE, verifySessionToken } from "@/lib/server/admin-auth";
import { logout } from "./actions";

export const metadata: Metadata = {
  title: { absolute: "LARA Admin" },
  robots: { index: false, follow: false },
};

/** Supabase dashboard link for this project, from its URL (https://<ref>.supabase.co). */
function supabaseDashboard() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url)?.[1];
  return ref ? `https://supabase.com/dashboard/project/${ref}` : null;
}

/** The admin area's own frame (no website header/footer). Pages check the session themselves. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const signedIn = await verifySessionToken((await cookies()).get(ADMIN_COOKIE)?.value);
  const supabase = supabaseDashboard();
  const external = [
    { label: "Google Analytics", href: "https://analytics.google.com/" },
    { label: "Search Console", href: "https://search.google.com/search-console" },
    { label: "Google Ads", href: "https://ads.google.com/" },
    ...(supabase ? [{ label: "Supabase", href: supabase }] : []),
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-[#F3F6FC]">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#081427]/95 text-white backdrop-blur-md">
        <div className="mx-auto flex min-h-16 w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2.5">
              <Logo variant="white" href={null} className="h-10" />
              <span className="rounded-full bg-white/12 px-2.5 py-0.5 font-display text-xs font-bold tracking-wider">ADMIN</span>
            </span>
            {signedIn && <AdminNav />}
          </div>
          {signedIn && (
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <a href="/cms/" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-white/75 hover:bg-white/8 hover:text-white">
                <FileEdit aria-hidden className="size-4" /> Content
              </a>
              <details className="relative">
                <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-full px-3 text-white/75 hover:bg-white/8 hover:text-white">
                  Tools <ArrowUpRight aria-hidden className="size-4" />
                </summary>
                <ul className="absolute right-0 z-50 mt-2 w-52 rounded-xl border border-line bg-white p-1.5 text-fg shadow-xl">
                  {external.map((l) => (
                    <li key={l.href}>
                      <a href={l.href} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-section-tint">
                        {l.label} <ArrowUpRight aria-hidden className="size-3.5 text-muted" />
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
              <form action={logout}>
                <button type="submit" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-white/75 hover:bg-white/8 hover:text-white">
                  <LogOut aria-hidden className="size-4" /> Sign out
                </button>
              </form>
            </div>
          )}
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}
