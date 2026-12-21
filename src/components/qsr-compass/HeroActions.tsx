"use client";

import { ArrowRight, Sparkles } from "lucide-react";

/** Hero buttons: tell the app (further down the page) what to do, then scroll to it. */
export function HeroActions() {
  const fire = (name: "qsr:start" | "qsr:sample") => {
    window.dispatchEvent(new Event(name));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("qsr-tool")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => fire("qsr:start")}
        className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-electric to-[#4b7dff] px-6 py-3 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(40,100,255,0.8)] transition-transform hover:-translate-y-0.5"
      >
        Analyze My QSR Business <ArrowRight aria-hidden className="size-4" />
      </button>
      <button type="button" onClick={() => fire("qsr:sample")} className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur hover:bg-white/15">
        <Sparkles aria-hidden className="size-4" /> Try Sample Restaurant
      </button>
    </div>
  );
}

/** Opens the report step and scrolls to the consultation form. */
export function ConsultButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("qsr:consult"))}
      className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-electric to-[#4b7dff] px-6 py-3 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(40,100,255,0.8)] hover:-translate-y-0.5"
    >
      Request a QSR Feasibility Consultation <ArrowRight aria-hidden className="size-4" />
    </button>
  );
}
