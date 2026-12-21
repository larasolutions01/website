"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Inbox, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/admin", label: "Insights", icon: BarChart3, match: (p: string) => p === "/admin" },
  { href: "/admin/leads", label: "Leads", icon: Inbox, match: (p: string) => p.startsWith("/admin/leads") },
  { href: "/admin/members", label: "Members", icon: Users, match: (p: string) => p.startsWith("/admin/members") },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin" className="flex items-center gap-1">
      {LINKS.map(({ href, label, icon: Icon, match }) => {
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
