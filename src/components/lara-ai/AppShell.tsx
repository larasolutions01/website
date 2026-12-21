"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowUpRight, LayoutGrid, LogOut, UserRound, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { SkipLink } from "@/components/layout/SkipLink";
import { site } from "@/content/site";
import { laraAiPath } from "@/lib/lara-ai/config";
import { cn } from "@/lib/utils";
import { LaraAuthProvider, useLaraAuth } from "./AuthProvider";

function NavLink({ href, icon: Icon, children }: { href: string; icon: LucideIcon; children: ReactNode }) {
  const pathname = usePathname();
  const active = href === laraAiPath() ? pathname === href || (pathname.startsWith(`${href}/`) && !pathname.startsWith(laraAiPath("account"))) : pathname.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("inline-flex h-9 items-center gap-2 rounded-full px-3 transition-colors", active ? "bg-white/12 text-white" : "text-white/75 hover:bg-white/8 hover:text-white")}
    >
      <Icon aria-hidden className="size-4" />
      <span className="max-w-[9rem] truncate">{children}</span>
    </Link>
  );
}

function TopBar() {
  const { status, profileState, signOut } = useLaraAuth();
  const member = status === "signed_in" ? profileState.profile : null;
  const firstName = member?.fullName.trim().split(/\s+/)[0];

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#081427]/95 text-white backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href={laraAiPath()} className="flex shrink-0 items-center gap-2.5 rounded-md" aria-label="LARA AI — home">
          <Logo variant="white" href={null} priority className="h-11" />
          <span className="rounded-full bg-gradient-to-r from-electric to-aqua px-2.5 py-0.5 font-display text-xs font-bold tracking-wider text-white">AI</span>
        </Link>
        <nav aria-label="LARA AI" className="flex items-center gap-1 text-sm">
          {member ? (
            <>
              <NavLink href={laraAiPath()} icon={LayoutGrid}>
                Tools
              </NavLink>
              <NavLink href={laraAiPath("account")} icon={UserRound}>
                {firstName || "Account"}
              </NavLink>
              <button
                type="button"
                onClick={signOut}
                className="inline-flex h-9 items-center gap-2 rounded-full px-3 text-white/75 transition-colors hover:bg-white/8 hover:text-white"
                aria-label="Sign out"
              >
                <LogOut aria-hidden className="size-4" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </>
          ) : (
            <a href="/" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-white/80 transition-colors hover:bg-white/8 hover:text-white">
              <span className="hidden sm:inline">LARA Solutions website</span>
              <span className="sm:hidden">Website</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </a>
          )}
        </nav>
      </div>
    </header>
  );
}

function AppFooter() {
  return (
    <footer className="border-t border-line bg-white/60">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          © {new Date().getFullYear()} {site.name}. LARA AI is powered by Google Gemini. Always review AI-generated text before you use it.
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {[
            { label: "Terms", href: "/terms" },
            { label: "Privacy", href: "/privacy#ai-tools" },
            { label: "Contact", href: "/contact" },
            { label: "Website", href: "/" },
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
  );
}

/** LARA AI's own frame (no website header/footer): auth state, top bar, footer. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <LaraAuthProvider>
      <div className="flex min-h-dvh flex-col bg-[#F3F6FC]">
        <SkipLink />
        <TopBar />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">
          <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">{children}</div>
        </main>
        <AppFooter />
      </div>
    </LaraAuthProvider>
  );
}
