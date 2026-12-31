"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  ["", "Overview"],
  ["/invoices", "Invoices"],
  ["/payments", "Payments"],
  ["/credit-notes", "Credit notes"],
  ["/expenses", "Expenses"],
  ["/recurring", "Recurring"],
  ["/reports", "Reports"],
  ["/quotes", "Quotes"],
  ["/proformas", "Proformas"],
  ["/clients", "Clients"],
  ["/settings", "Settings"],
] as const;

export function AccountsNav() {
  const path = usePathname();
  return (
    <nav aria-label="Accounts" className="-mx-4 mb-7 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1 rounded-full border border-line bg-white p-1">
        {LINKS.map(([to, label]) => {
          const href = `/admin/accounts${to}`;
          const active = to ? path.startsWith(href) || (to === "/expenses" && path.startsWith("/admin/accounts/vendors")) : path === href;
          return (
            <li key={to}>
              <Link href={href} aria-current={active ? "page" : undefined} className={cn("block whitespace-nowrap rounded-full px-3.5 py-2 text-sm transition-colors", active ? "bg-ink font-semibold text-white" : "text-body hover:bg-section-tint")}>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
