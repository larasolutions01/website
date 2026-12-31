import type { Metadata } from "next";
import { adminConfigured } from "@/lib/server/admin-auth";
import { serviceRest } from "@/lib/server/supabase-admin";
import { LoginForm, StaffLoginForm } from "./LoginForm";

export const metadata: Metadata = { title: { absolute: "Admin sign in | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  const staffReady = serviceRest() !== null;
  const oldPassword = adminConfigured();
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <section className="theme-dark section-theme w-full max-w-md rounded-3xl p-6 shadow-2xl sm:p-8">
        <h1 className="text-3xl font-semibold text-white">Admin sign in</h1>
        <p className="mt-2 text-sm text-white/70">For the LARA Solutions team. AI Lab accounts don&apos;t work here.</p>
        {staffReady ? (
          <StaffLoginForm />
        ) : (
          <p className="mt-8 rounded-2xl border border-white/15 bg-white/5 p-5 text-sm text-white/80">
            Staff logins need <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code>. See docs/ADMIN.md.
          </p>
        )}
        {oldPassword && (
          <details className="mt-6 border-t border-white/10 pt-4 text-sm text-white/70">
            <summary className="cursor-pointer hover:text-white">Use the old shared password</summary>
            <p className="mt-2">Opens Insights, Leads and Members only, never Accounts.</p>
            <LoginForm />
          </details>
        )}
      </section>
    </div>
  );
}
