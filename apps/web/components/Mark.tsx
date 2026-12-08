import { useId } from "react";

/**
 * The QKEY mark: a "Q" ring of 16 key segments (one keyset), a key-bit tail and a Merkle-root
 * core. Same geometry as the DEX Screener logo in marketing/brand. `animated` runs a light pulse
 * around the segments (CSS only, disabled for prefers-reduced-motion).
 */
export function Mark({
  size = 28,
  animated = false,
  className,
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const N = 16;
  const cx = 45;
  const cy = 45;
  const R = 27;
  const w = R * 0.2;
  const gap = 0.075;
  const mint = [124, 243, 200];
  const peri = [139, 155, 255];
  const mix = (k: number) =>
    `rgb(${mint.map((m, i) => Math.round(m + (peri[i] - m) * k)).join(",")})`;
  const pt = (a: number, r = R) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const segs = Array.from({ length: N }, (_, i) => {
    const a0 = -Math.PI / 2 + (i / N) * Math.PI * 2 + gap / 2;
    const a1 = -Math.PI / 2 + ((i + 1) / N) * Math.PI * 2 - gap / 2;
    const [x0, y0] = pt(a0);
    const [x1, y1] = pt(a1);
    const k = i / (N - 1);
    return {
      d: `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      color: mix(k < 0.5 ? k * 2 : (1 - k) * 2),
      delay: `${((i / N) * 3 - 3).toFixed(3)}s`,
    };
  });
  // Tail along 45 degrees; teeth perpendicular (towards bottom-left).
  const u = [Math.SQRT1_2, Math.SQRT1_2];
  const v = [-Math.SQRT1_2, Math.SQRT1_2];
  const along = (d: number, p = 0) => [cx + u[0] * d + v[0] * p, cy + u[1] * d + v[1] * p];
  const tw = w * 0.92;
  const [sx, sy] = along(R * 0.42);
  const [ex, ey] = along(R * 1.72);
  const teeth = [
    [1.36, 0.3],
    [1.58, 0.19],
  ].map(([pos, len]) => {
    const [ax, ay] = along(R * pos, 0);
    const [bx, by] = along(R * pos, tw * 0.3 + R * len);
    return { ax, ay, bx, by };
  });
  const s = R * 0.15;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient
          id={`t${id}`}
          x1={sx}
          y1={sy}
          x2={ex}
          y2={ey}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#7cf3c8" />
          <stop offset="1" stopColor="#8b9bff" />
        </linearGradient>
      </defs>
      <circle
        cx={cx}
        cy={cy}
        r={R * 0.6}
        fill="none"
        stroke="rgba(255,255,255,0.07)"
        strokeWidth="0.4"
      />
      {segs.map((g, i) => (
        <path
          key={i}
          d={g.d}
          fill="none"
          stroke={g.color}
          strokeWidth={w}
          className={animated ? "mark-seg" : undefined}
          style={animated ? { color: g.color, animationDelay: g.delay } : { opacity: 0.85 }}
        />
      ))}
      <line
        x1={sx}
        y1={sy}
        x2={ex}
        y2={ey}
        stroke="#05070a"
        strokeWidth={tw + w * 0.5}
        strokeLinecap="round"
      />
      {teeth.map((t, i) => (
        <line
          key={i}
          x1={t.ax}
          y1={t.ay}
          x2={t.bx}
          y2={t.by}
          stroke={`url(#t${id})`}
          strokeWidth={tw * 0.66}
        />
      ))}
      <line
        x1={sx}
        y1={sy}
        x2={ex}
        y2={ey}
        stroke={`url(#t${id})`}
        strokeWidth={tw}
        strokeLinecap="round"
      />
      <rect
        x={cx - s / 2}
        y={cy - s / 2}
        width={s}
        height={s}
        fill="#c9fbe9"
        transform={`rotate(45 ${cx} ${cy})`}
        className={animated ? "mark-core" : undefined}
      />
    </svg>
  );
}
