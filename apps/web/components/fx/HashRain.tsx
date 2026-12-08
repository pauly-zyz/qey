"use client";

import { useEffect, useRef } from "react";

const HEX = "0123456789abcdef";

/**
 * Subtle hero backdrop: columns of hex digits drifting down, like hash chains being walked.
 * Pauses when off-screen or hidden; disabled for prefers-reduced-motion.
 */
export function HashRain({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 14;
    let cols: { y: number; speed: number; len: number }[] = [];
    let w = 0;
    let h = 0;
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.ceil(w / (size * 1.6));
      cols = Array.from({ length: n }, () => ({
        y: Math.random() * h,
        speed: 0.25 + Math.random() * 0.7,
        len: 6 + Math.floor(Math.random() * 14),
      }));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(canvas);

    let raf = 0;
    let frame = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (!visible || document.hidden) return;
      frame++;
      ctx.clearRect(0, 0, w, h);
      ctx.font = `${size - 2}px "JetBrains Mono Variable", monospace`;
      cols.forEach((c, i) => {
        c.y += c.speed;
        if (c.y - c.len * size > h) {
          c.y = -Math.random() * 200;
          c.speed = 0.25 + Math.random() * 0.7;
        }
        const x = i * size * 1.6 + 4;
        for (let k = 0; k < c.len; k++) {
          const y = c.y - k * size;
          if (y < -size || y > h + size) continue;
          const a = (1 - k / c.len) * (k === 0 ? 0.55 : 0.16);
          ctx.fillStyle = k === 0 ? `rgba(200,255,236,${a})` : `rgba(124,243,200,${a})`;
          // digits change slowly so the columns shimmer
          const d = HEX[(i * 7 + k * 13 + Math.floor((frame + i * 11) / 18)) % 16];
          ctx.fillText(d, x, y);
        }
      });
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none ${className}`} />;
}
