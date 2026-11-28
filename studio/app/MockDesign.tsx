import type { Profile } from "@/lib/profile";
import styles from "./studio.module.css";

/** 2D drawing of the profile with overall size and hole diameters, shown before the CAD build. */
export type MockLabel = { text: string; x: number; y: number; angle: number; height: number; color?: string };

export default function MockDesign({ plan, leaving, inline = false, label }: {
  plan: Profile; leaving: boolean; inline?: boolean; label?: MockLabel;
}) {
  const xs = plan.outline.map(p => p[0]), ys = plan.outline.map(p => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const pad = Math.max(w, h) * 0.22;
  const font = Math.max(w, h) * 0.045;
  // SVG y grows downward; flip so the drawing reads like the CAD view.
  const fy = (y: number) => minY + h - (y - minY);
  const points = plan.outline.map(([x, y]) => `${x},${fy(y)}`).join(" ");
  const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

  return (
    <div className={inline ? styles.mockCard : styles.mock} data-leaving={leaving || undefined} aria-label="Mock design">
      <svg viewBox={`${minX - pad} ${minY - pad} ${w + pad * 2} ${h + pad * 2}`} role="img">
        <title>{`${plan.title}: ${fmt(w)} × ${fmt(h)} mm`}</title>
        <defs>
          <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#1E2940" strokeWidth={Math.max(w, h) * 0.002} />
          </pattern>
        </defs>
        <rect x={minX - pad} y={minY - pad} width={w + pad * 2} height={h + pad * 2} fill="url(#grid)" />
        <polygon className={styles.mockOutline} points={points} strokeWidth={Math.max(w, h) * 0.008} />
        {plan.holes.map((hole, i) => (
          <g key={i}>
            <circle cx={hole.x_mm} cy={fy(hole.y_mm)} r={hole.diameter_mm / 2} className={styles.mockHole} strokeWidth={Math.max(w, h) * 0.006} />
            <text x={hole.x_mm + hole.diameter_mm / 2 + font * 0.4} y={fy(hole.y_mm) - hole.diameter_mm / 2} fontSize={font * 0.8} className={styles.mockLabel}>
              ⌀{fmt(hole.diameter_mm)}
            </text>
          </g>
        ))}
        {label && (
          <text x={label.x} y={fy(label.y)} fontSize={label.height} textAnchor="middle" dominantBaseline="central"
            transform={`rotate(${-label.angle} ${label.x} ${fy(label.y)})`} fill={label.color ?? "#8FA8FF"} className={styles.mockText}>
            {label.text}
          </text>
        )}
        <line x1={minX} x2={minX + w} y1={minY + h + pad * 0.45} y2={minY + h + pad * 0.45} className={styles.mockDim} strokeWidth={Math.max(w, h) * 0.004} />
        <text x={minX + w / 2} y={minY + h + pad * 0.45 + font * 1.3} fontSize={font} textAnchor="middle" className={styles.mockLabel}>{fmt(w)} mm</text>
        <line y1={minY} y2={minY + h} x1={minX - pad * 0.45} x2={minX - pad * 0.45} className={styles.mockDim} strokeWidth={Math.max(w, h) * 0.004} />
        <text x={minX - pad * 0.45 - font * 0.6} y={minY + h / 2} fontSize={font} textAnchor="middle"
          transform={`rotate(-90 ${minX - pad * 0.45 - font * 0.6} ${minY + h / 2})`} className={styles.mockLabel}>{fmt(h)} mm</text>
      </svg>
      <p className={styles.mockCaption}>{plan.title} · {fmt(plan.thickness_mm)} mm thick{plan.holes.length ? ` · ${plan.holes.length} hole${plan.holes.length === 1 ? "" : "s"}` : ""}</p>
    </div>
  );
}
