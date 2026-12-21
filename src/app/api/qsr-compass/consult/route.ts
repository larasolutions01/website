import { qsrConsultSchema } from "@/lib/validation";
import { handleSubmission } from "@/lib/server/submission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * LARA QSR Compass — consultation request. Goes through the normal lead
 * pipeline. The visitor's analysis is never sent automatically: only the short
 * summary they saw and opted to share (no addresses, rents or full model).
 */
export async function POST(request: Request) {
  return handleSubmission(request, {
    schema: qsrConsultSchema,
    successMessage: "Thank you — your request is with the LARA Solutions team. We’ll reply by email, usually within one working day.",
    toLead: (d, meta) => ({
      type: "qsr_consult",
      name: d.fullName,
      email: d.email,
      company: d.company,
      phone: d.phone,
      industry: "Restaurants & QSR",
      service: "QSR feasibility consultation",
      message: [`Concept: ${d.concept}`, `City: ${d.city}`, `Stage: ${d.stage}`, "", d.challenge].join("\n"),
      details: { source: "qsr-compass", stage: d.stage, city: d.city, concept: d.concept, ...(d.shareSummary && d.summary ? { analysisSummary: d.summary } : {}) },
      consent: d.consent,
      meta,
    }),
  });
}
