/** Hero illustration: a stylised report card. Decorative — real results come from the visitor's inputs. */
export function CompassGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 420 340" className={className} role="img" aria-label="Illustration of a QSR decision report with site scores and a break-even chart">
      <defs>
        <linearGradient id="qc-card" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.05" />
        </linearGradient>
        <linearGradient id="qc-bar" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2864ff" />
          <stop offset="1" stopColor="#00c9e8" />
        </linearGradient>
      </defs>
      <rect x="10" y="10" width="400" height="320" rx="22" fill="url(#qc-card)" stroke="#ffffff" strokeOpacity="0.18" />
      <text x="34" y="46" fill="#9fc1ff" fontSize="11" fontWeight="700" letterSpacing="2">
        QSR DECISION REPORT
      </text>
      <text x="34" y="70" fill="#ffffff" fontSize="18" fontWeight="600">
        Site comparison
      </text>
      {[
        ["Site A", 0.73, "73"],
        ["Site B", 0.69, "69"],
        ["Site C", 0, "Blocked"],
      ].map(([label, v, t], i) => (
        <g key={label as string} transform={`translate(34 ${92 + i * 30})`}>
          <text y="12" fill="#c9d6f2" fontSize="12">
            {label}
          </text>
          <rect x="62" y="2" width="200" height="12" rx="6" fill="#ffffff" fillOpacity="0.1" />
          {(v as number) > 0 && <rect x="62" y="2" width={200 * (v as number)} height="12" rx="6" fill="url(#qc-bar)" />}
          <text x="272" y="12" fill={(v as number) > 0 ? "#ffffff" : "#ff9a9e"} fontSize="12" fontWeight="600">
            {t}
          </text>
        </g>
      ))}
      <g transform="translate(34 196)">
        <text fill="#ffffff" fontSize="13" fontWeight="600">
          Break-even
        </text>
        <line x1="0" y1="104" x2="230" y2="104" stroke="#ffffff" strokeOpacity="0.25" />
        <polyline points="0,96 230,20" fill="none" stroke="#2864ff" strokeWidth="3" strokeLinecap="round" />
        <polyline points="0,62 230,44" fill="none" stroke="#ffad55" strokeWidth="3" strokeLinecap="round" />
        <line x1="141" y1="12" x2="141" y2="104" stroke="#ffffff" strokeDasharray="4 4" strokeOpacity="0.7" />
      </g>
      <g transform="translate(286 200)">
        <rect width="100" height="100" rx="14" fill="#ffffff" fillOpacity="0.08" stroke="#ffffff" strokeOpacity="0.15" />
        <circle cx="50" cy="44" r="24" fill="none" stroke="#00c9e8" strokeWidth="3" />
        <path d="M50 26 L56 44 L50 62 L44 44 Z" fill="#ffffff" />
        <circle cx="50" cy="44" r="3" fill="#081427" />
        <text x="50" y="86" textAnchor="middle" fill="#c9d6f2" fontSize="10">
          Know where
        </text>
      </g>
    </svg>
  );
}
