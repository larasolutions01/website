"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Container } from "lucide-react";
import { AiToolRunner } from "@/components/ai-tools/AiToolRunner";
import { AuthGate } from "@/components/lara-ai/AuthGate";
import { useLaraAuth } from "@/components/lara-ai/AuthProvider";
import { buttonClasses } from "@/components/ui/Button";
import { CONTAINER_IQ_PATH } from "@/content/tools";
import { aiTools, getTool, toolPath } from "@/lib/ai-tools/registry";

/**
 * Every AI Lab tool needs the one free AI Lab account: signed-out visitors see
 * the sign-up / sign-in screen in place of the tool, then the tool itself. The
 * page around it (description, FAQ) stays public.
 */
export function LabGate({ next, children }: { next: string; children: ReactNode }) {
  return <AuthGate next={next}>{children}</AuthGate>;
}

/** An AI writing tool on its AI Lab page (behind the account). */
export function LabToolRunner({ slug }: { slug: string }) {
  const tool = getTool(slug);
  if (!tool) return null;
  return (
    <LabGate next={`/ai-lab/${slug}`}>
      <AiToolRunner tool={tool} />
    </LabGate>
  );
}

/** Light page frame for account pages (below the fixed AI Lab bar). */
export function LabFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[75vh] bg-[#F3F6FC] pt-28 sm:pt-32">
      <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">{children}</div>
    </div>
  );
}

/** Signed in: a greeting and every tool one click away. */
function WelcomeBar() {
  const { profileState } = useLaraAuth();
  const first = profileState.profile?.fullName.trim().split(/\s+/)[0];
  return (
    <div className="flex flex-col gap-4 rounded-3xl border border-line bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <div>
        <p className="eyebrow">Your AI Lab</p>
        <h2 className="mt-2 font-display text-2xl font-semibold text-fg">{first ? `Welcome, ${first}.` : "Welcome."} Every tool is ready.</h2>
        <p className="mt-1 text-sm text-body">Pick a tool below — they all work right here, with your one free account.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={CONTAINER_IQ_PATH} className={buttonClasses({})}>
          <Container aria-hidden className="size-4" /> ContainerIQ
        </Link>
        {aiTools.map((t) => (
          <Link key={t.slug} href={toolPath(t.slug)} className={buttonClasses({ variant: "secondary" })}>
            {t.name}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** AI Lab home, just below the hero: sign up / sign in, or (signed in) a welcome with every tool one click away. */
export function LabWelcome() {
  return (
    <AuthGate next="/ai-lab">
      <WelcomeBar />
    </AuthGate>
  );
}
