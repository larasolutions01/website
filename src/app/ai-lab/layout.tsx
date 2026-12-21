import { AiLabShell } from "@/components/ai-lab/AiLabShell";

/**
 * LARA AI Lab — the free tools (ContainerIQ and the AI writing tools, one free account) in a
 * window of their own: opened in a new tab from the website's "AI Lab" button,
 * with the AI Lab's own top bar and footer instead of the website's. Indexable;
 * the old /ai-tools addresses redirect here (next.config.ts).
 */
export default function AiLabLayout({ children }: { children: React.ReactNode }) {
  return <AiLabShell>{children}</AiLabShell>;
}
