import type { Metadata } from "next";
import { LabFrame } from "@/components/ai-lab/LabGate";
import { AuthCallback } from "@/components/lara-ai/AuthCallback";

export const metadata: Metadata = { title: "Signing in", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function LaraAiAuthCallbackPage() {
  return (
    <LabFrame>
      <AuthCallback />
    </LabFrame>
  );
}
