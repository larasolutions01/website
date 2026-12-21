import type { Metadata } from "next";
import { adminConfigured } from "@/lib/server/admin-auth";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: { absolute: "Admin sign in | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  const configured = adminConfigured();
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <section className="theme-dark section-theme w-full max-w-md rounded-3xl p-8 shadow-2xl">
        <h1 className="text-3xl font-semibold text-white">Admin sign in</h1>
        <p className="mt-2 text-sm text-white/70">Insights, leads and content tools for the LARA Solutions team.</p>
        {configured ? (
          <LoginForm />
        ) : (
          <div className="mt-8 rounded-2xl border border-white/15 bg-white/5 p-5 text-sm text-white/80">
            The admin area is disabled because <code>ADMIN_PASSWORD</code> (12+ characters) and <code>ADMIN_SESSION_SECRET</code> (32+ characters) are not set.
            See the README for setup.
          </div>
        )}
      </section>
    </div>
  );
}
