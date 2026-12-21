"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowUpRight, Compass, Container, LayoutGrid, LogIn, LogOut, Sparkles, Store, UserRound, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { SkipLink } from "@/components/layout/SkipLink";
import { site } from "@/content/site";
import { AI_LAB_PATH, CONTAINER_IQ_PATH, QSR_COMPASS_PATH } from "@/content/tools";
import { laraAiPath } from "@/lib/lara-ai/config";
import { cn } from "@/lib/utils";
import { LaraAuthProvider, useLaraAuth } from "@/components/lara-ai/AuthProvider";

type Tab = { label: string; href: string; icon: LucideIcon; external?: boolean };

/** The AI Lab's own tabs. The Opportunity Finder (a website page) opens in a new tab. */
const TABS: Tab[] = [
  { label: "Lab home", href: AI_LAB_PATH, icon: LayoutGrid },
  { label: "ContainerIQ", href: CONTAINER_IQ_PATH, icon: Container },
  { label: "QSR Compass", href: QSR_COMPASS_PATH, icon: Store },
  { label: "AI writing tools", href: `${AI_LAB_PATH}#tools`, icon: Sparkles },
  { label: "Opportunity Finder", href: "/opportunity-finder", icon: Compass, external: true },
];

/** Signed in: name (→ account) and sign out. Signed out: sign in. */
function AccountChip() {
  const { status, profileState, signOut } = useLaraAuth();
  const pill = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm text-white/80 transition-colors hover:bg-white/8 hover:text-white";
  if (status === "signed_in") {
    const first = profileState.profile?.fullName.trim().split(/\s+/)[0];
    return (
      <>
        <Link href={laraAiPath("account")} className={pill}>
          <UserRound aria-hidden className="size-4" />
          <span className="max-w-[8rem] truncate">{first || "Account"}</span>
        </Link>
        <button type="button" onClick={signOut} className={pill} aria-label="Sign out">
          <LogOut aria-hidden className="size-4" />
          <span className="hidden xl:inline">Sign out</span>
        </button>
      </>
    );
  }
  if (status === "signed_out")
    return (
      <Link href={`${AI_LAB_PATH}?mode=sign-in#start`} className={pill}>
        <LogIn aria-hidden className="size-4" /> Sign in
      </Link>
    );
  return null;
}

function TabLink({ tab, pathname }: { tab: Tab; pathname: string }) {
  // "Lab home" is active on the home page and on the AI tool showcase pages; ContainerIQ on its own page.
  const writing = pathname.startsWith(`${AI_LAB_PATH}/`) && !pathname.startsWith(CONTAINER_IQ_PATH) && !pathname.startsWith(QSR_COMPASS_PATH) && !/\/(account|auth|reset-password)/.test(pathname);
  const active = !tab.external && (tab.href === AI_LAB_PATH ? pathname === AI_LAB_PATH : tab.href.endsWith("#tools") ? writing : pathname.startsWith(tab.href));
  const cls = cn(
    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-colors",
    active ? "bg-white/12 text-white" : "text-white/75 hover:bg-white/8 hover:text-white",
  );
  const body = (
    <>
      <tab.icon aria-hidden className="size-4" />
      {tab.label}
      {tab.external && (
        <>
          <ArrowUpRight aria-hidden className="size-3.5 opacity-70" />
          <span className="sr-only"> (opens in a new tab)</span>
        </>
      )}
    </>
  );
  return tab.external ? (
    <a href={tab.href} target="_blank" rel="opener" className={cls}>
      {body}
    </a>
  ) : (
    <Link href={tab.href} aria-current={active ? "page" : undefined} className={cls}>
      {body}
    </Link>
  );
}

/**
 * LARA AI Lab — its own window (opened in a new tab from the website's "AI Lab"
 * button), with its own top bar and footer instead of the website's.
 */
export function AiLabShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <LaraAuthProvider>
      <SkipLink />
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-[#081427]/90 text-white backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href={AI_LAB_PATH} className="flex shrink-0 items-center gap-2.5 rounded-md" aria-label="LARA AI Lab — home">
            <Logo variant="white" href={null} priority className="h-11" />
            <span className="rounded-full bg-gradient-to-r from-electric to-aqua px-2.5 py-0.5 font-display text-xs font-bold tracking-wider text-white">AI LAB</span>
          </Link>
          <nav aria-label="AI Lab" className="hidden items-center gap-1 md:flex">
            {TABS.map((t) => (
              <TabLink key={t.href} tab={t} pathname={pathname} />
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <AccountChip />
            <a href="/" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm text-white/80 transition-colors hover:bg-white/8 hover:text-white">
              <span className="hidden xl:inline">LARA Solutions website</span>
              <span className="xl:hidden">Website</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </a>
          </div>
        </div>
        {/* Phones and small tablets: the tabs scroll sideways under the bar. */}
        <nav aria-label="AI Lab tools" className="flex gap-1 overflow-x-auto border-t border-white/10 px-3 py-1.5 md:hidden">
          {TABS.map((t) => (
            <TabLink key={t.href} tab={t} pathname={pathname} />
          ))}
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © {new Date().getFullYear()} {site.name} · LARA AI Lab — free tools for growing businesses. AI features are powered by Google Gemini; always review AI-generated text.
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {[
              { label: "Privacy", href: pathname.startsWith(QSR_COMPASS_PATH) ? "/privacy#qsr-compass" : "/privacy#ai-tools" },
              { label: "Terms", href: "/terms" },
              { label: "Contact us", href: "/contact" },
            ].map((l) => (
              <li key={l.href}>
                <a href={l.href} className="hover:text-fg">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </footer>
    </LaraAuthProvider>
  );
}
