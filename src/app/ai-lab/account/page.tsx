import type { Metadata } from "next";
import { LabFrame } from "@/components/ai-lab/LabGate";
import { AuthGate } from "@/components/lara-ai/AuthGate";
import { AccountPanel } from "@/components/lara-ai/AccountPanel";
import { laraAiPath } from "@/lib/lara-ai/config";

export const metadata: Metadata = { title: "Your AI Lab account", robots: { index: false, follow: false } };

export default function LaraAiAccountPage() {
  return (
    <LabFrame>
      <AuthGate next={laraAiPath("account")}>
        <AccountPanel />
      </AuthGate>
    </LabFrame>
  );
}
