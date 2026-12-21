import type { ContainerKind } from "@/lib/container-iq/containers";

/** Small side-view sketch of a container type (for the picker; not a loading plan). */
export function KindIcon({ kind, className }: { kind: ContainerKind; className?: string }) {
  return (
    <svg viewBox="0 0 64 34" className={className} aria-hidden fill="none" strokeLinejoin="round">
      {kind === "dry" && (
        <>
          <rect x="3" y="5" width="58" height="24" rx="1.5" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.6" />
          {[12, 20, 28, 36, 44].map((x) => (
            <line key={x} x1={x} y1="8" x2={x} y2="26" stroke="currentColor" strokeOpacity="0.35" />
          ))}
          <line x1="56" y1="7" x2="56" y2="27" stroke="currentColor" strokeWidth="1.4" />
        </>
      )}
      {kind === "open_top" && (
        <>
          <path d="M3 9v20h58V9" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3 9h58" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2.5 2.5" strokeOpacity="0.6" />
          {/* crane hook lowering a crate through the open roof */}
          <line x1="30" y1="0" x2="30" y2="6" stroke="currentColor" strokeWidth="1.2" />
          <rect x="24" y="6" width="12" height="9" rx="1" fill="currentColor" fillOpacity="0.55" />
          <line x1="56" y1="11" x2="56" y2="27" stroke="currentColor" strokeWidth="1.4" />
        </>
      )}
      {kind === "flat_rack" && (
        <>
          <rect x="3" y="25" width="58" height="5" rx="1" fill="currentColor" fillOpacity="0.5" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3 25V8h4v17M61 25V8h-4v17" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.4" />
          {/* wide, tall machine on the deck */}
          <rect x="16" y="11" width="30" height="14" rx="1.5" fill="currentColor" fillOpacity="0.55" />
          <rect x="22" y="6" width="10" height="5" rx="1" fill="currentColor" fillOpacity="0.4" />
        </>
      )}
    </svg>
  );
}
