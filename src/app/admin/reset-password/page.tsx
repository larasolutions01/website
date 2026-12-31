import type { Metadata } from "next";
import { ResetForms } from "./ResetForms";

export const metadata: Metadata = { title: { absolute: "Reset your password | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <section className="theme-dark section-theme w-full max-w-md rounded-3xl p-6 shadow-2xl sm:p-8">
        <h1 className="text-3xl font-semibold text-white">Reset your password</h1>
        <ResetForms />
      </section>
    </div>
  );
}
