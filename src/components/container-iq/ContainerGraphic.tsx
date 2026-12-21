/** Decorative illustration of a container with cargo (marketing only — never used as a loading plan). */
export function ContainerGraphic({ className }: { className?: string }) {
  const boxes = [
    [18, 70, 46, 34, "#2a78d6"],
    [66, 70, 46, 34, "#2a78d6"],
    [114, 70, 46, 34, "#1baf7a"],
    [18, 36, 46, 32, "#2a78d6"],
    [66, 36, 46, 32, "#eb6834"],
    [162, 52, 58, 52, "#eb6834"],
    [222, 58, 40, 46, "#1baf7a"],
    [114, 40, 46, 28, "#eda100"],
  ] as const;
  return (
    <svg viewBox="0 0 300 140" className={className} aria-hidden>
      <defs>
        <linearGradient id="cg-shell" x1="0" x2="1">
          <stop offset="0" stopColor="#0b1f45" />
          <stop offset="1" stopColor="#123a8f" />
        </linearGradient>
      </defs>
      <rect x="6" y="20" width="270" height="92" rx="6" fill="url(#cg-shell)" />
      {Array.from({ length: 13 }, (_, i) => (
        <line key={i} x1={20 + i * 20} y1="24" x2={20 + i * 20} y2="108" stroke="white" strokeOpacity="0.06" strokeWidth="6" />
      ))}
      <rect x="12" y="26" width="258" height="80" rx="3" fill="#081427" opacity="0.55" />
      {boxes.map(([x, y, w, h, c], i) => (
        <g key={i}>
          <rect x={x} y={y} width={w} height={h} rx="2.5" fill={c} />
          <line x1={x + w / 2} y1={y} x2={x + w / 2} y2={y + h} stroke="white" strokeOpacity="0.35" />
        </g>
      ))}
      <rect x="270" y="20" width="10" height="92" rx="2" fill="#2864ff" />
      <line x1="275" y1="34" x2="275" y2="98" stroke="white" strokeOpacity="0.6" strokeWidth="1.5" />
      <rect x="6" y="114" width="274" height="5" rx="2" fill="#0b1f45" opacity="0.5" />
    </svg>
  );
}
