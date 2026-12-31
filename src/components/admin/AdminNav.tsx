"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, History, Inbox, ReceiptIndianRupee, UserCog, Users } from "lucide-react";
import type { Permission } from "@/lib/staff/roles";
import { cn } from "@/lib/utils";

const LINKS: { href: string; label: string; icon: typeof BarChart3; needs: Permission; match: (p: string) => boolean }[] = [
  { href: "/admin", label: "Insights", icon: BarChart3, needs: "insights", match: (p) => p === "/admin" },
  { href: "/admin/leads", label: "Leads", icon: Inbox, needs: "insights", match: (p) => p.startsWith("/admin/leads") },
  { href: "/admin/members", label: "Members", icon: Users, needs: "insights", match: (p) => p.startsWith("/admin/members") },
  { href: "/admin/accounts", label: "Accounts", icon: ReceiptIndianRupee, needs: "accounts:read", match: (p) => p.startsWith("/admin/accounts") },
  { href: "/admin/staff", label: "Staff", icon: UserCog, needs: "staff", match: (p) => p.startsWith("/admin/staff") },
  { href: "/admin/activity", label: "Activity", icon: History, needs: "staff", match: (p) => p.startsWith("/admin/activity") },
];

/** Links this person can use. Hiding a link is only tidiness: each page checks access itself. */
export function AdminNav({ permissions }: { permissions: Permission[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin" className="flex flex-wrap items-center gap-1">
      {LINKS.filter((l) => permissions.includes(l.needs)).map(({ href, label, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn("inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm transition-colors", active ? "bg-white/12 font-semibold text-white" : "text-white/75 hover:bg-white/8 hover:text-white")}
          >
            <Icon aria-hidden className="size-4" /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
