import { useId } from "react";

/** The Vision mark: a glossy blue lens inside a dark navy ring. */
export function VisionMark({ size = 28 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-lens`} cx="0.38" cy="0.32" r="0.75">
          <stop offset="0" stopColor="#8EA9FF" />
          <stop offset="0.45" stopColor="#4466F0" />
          <stop offset="1" stopColor="#1D35A8" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill="#0F1729" />
      <circle cx="32" cy="32" r="18.5" fill={`url(#${id}-lens)`} />
      <ellipse cx="26.5" cy="24" rx="6" ry="3.6" fill="#FFFFFF" opacity="0.85" transform="rotate(-18 26.5 24)" />
    </svg>
  );
}

/** Mark plus the "Vision" wordmark. */
export default function VisionLogo({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <div className={className} role="img" aria-label="Vision">
      <VisionMark size={size} />
      <span aria-hidden="true">Vision</span>
    </div>
  );
}
