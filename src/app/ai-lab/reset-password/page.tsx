import type { Metadata } from "next";
import { LabFrame } from "@/components/ai-lab/LabGate";
import { ResetPassword } from "@/components/lara-ai/ResetPassword";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false, follow: false } };

export default function LaraAiResetPasswordPage() {
  return (
    <LabFrame>
      <ResetPassword />
    </LabFrame>
  );
}
