"use client";

import Link from "next/link";
import { MessageSquareText } from "lucide-react";
import { ToolCard } from "@/components/ai-tools/ToolCard";
import { aiTools } from "@/lib/ai-tools/registry";
import { laraAiPath } from "@/lib/lara-ai/config";
import { useLaraAuth } from "./AuthProvider";

/** Signed-in home: a greeting and every tool. */
export function Dashboard() {
  const { profileState } = useLaraAuth();
  const firstName = profileState.profile?.fullName.trim().split(/\s+/)[0];

  return (
    <div>
      <p className="eyebrow">LARA AI</p>
      <h1 className="mt-3 font-display text-3xl font-semibold text-fg sm:text-4xl">{firstName ? `Welcome, ${firstName}.` : "Welcome."}</h1>
      <p className="mt-3 max-w-2xl text-lg text-body">Pick a tool, describe what you need, and get ready-to-use copy in seconds.</p>

      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {aiTools.map((t) => (
          <ToolCard key={t.slug} tool={t} href={laraAiPath(t.slug)} badge={null} />
        ))}
        <div className="flex flex-col justify-between rounded-3xl border border-dashed border-line-strong bg-white/60 p-7">
          <div>
            <span className="flex size-12 items-center justify-center rounded-2xl bg-section-tint text-accent">
              <MessageSquareText aria-hidden className="size-6" />
            </span>
            <h2 className="mt-6 text-xl font-semibold text-fg">Need something bigger?</h2>
            <p className="mt-2 leading-relaxed text-body">LARA Solutions builds custom AI tools, automations and growth programmes for businesses.</p>
          </div>
          <Link href="/contact" className="mt-6 text-sm font-semibold text-accent hover:underline">
            Talk to our team →
          </Link>
        </div>
      </div>

      <p className="mt-10 text-sm text-muted">
        Free to use with a fair daily limit. Inputs go to Google Gemini to generate your results; we don&apos;t store them. Please don&apos;t enter personal or confidential
        information.
      </p>
    </div>
  );
}
