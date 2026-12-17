"use client";

import { useEffect, useRef } from "react";

type Node = { x: number; y: number; vx: number; vy: number; r: number; hue: 0 | 1 };
type Pulse = { a: number; b: number; t: number; speed: number; hue: 0 | 1 };

const COLORS = [
  [124, 243, 200], // accent (mint)
  [139, 155, 255], // accent-2 (violet)
] as const;

/**
 * Site-wide animated backdrop: a slowly drifting graph of key nodes. Nearby nodes link up, and
 * light pulses run along the links like signatures being checked against a Merkle path. Nodes lean
 * gently towards the cursor. Fixed behind all content, ignores pointer events, pauses when the tab
 * is hidden, and draws a single still frame for prefers-reduced-motion.
 */
export function NetworkBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let w = 0;
    let h = 0;
    let nodes: Node[] = [];
    const pulses: Pulse[] = [];
    const mouse = { x: -9999, y: -9999 };
    let link = 150;

    const seed = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      link = w < 640 ? 110 : 150;
      const count = Math.round(Math.min(110, Math.max(36, (w * h) / 16000)));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.22,
        vy: (Math.random() - 0.5) * 0.22,
        r: 0.8 + Math.random() * 1.6,
        hue: Math.random() < 0.62 ? 0 : 1,
      }));
      pulses.length = 0;
    };

    const rgba = (hue: 0 | 1, a: number) => {
      const [r, g, b] = COLORS[hue];
      return `rgba(${r},${g},${b},${a})`;
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const n = nodes.length;
      const l2 = link * link;
      const edges: [number, number][] = [];

      for (let i = 0; i < n; i++) {
        const p = nodes[i];
        for (let j = i + 1; j < n; j++) {
          const q = nodes[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > l2) continue;
          edges.push([i, j]);
          const a = (1 - d2 / l2) * 0.16;
          ctx.strokeStyle = rgba(p.hue, a);
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
        }
      }

      for (const p of nodes) {
        const dx = mouse.x - p.x;
        const dy = mouse.y - p.y;
        const near = Math.max(0, 1 - Math.hypot(dx, dy) / 220);
        ctx.fillStyle = rgba(p.hue, 0.35 + near * 0.55);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + near * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pulses: a bright dot with a short glow tail travelling along a link.
      if (!still && edges.length && pulses.length < 7 && Math.random() < 0.05) {
        const [a, b] = edges[Math.floor(Math.random() * edges.length)];
        pulses.push({ a, b, t: 0, speed: 0.008 + Math.random() * 0.012, hue: nodes[a].hue });
      }
      for (let k = pulses.length - 1; k >= 0; k--) {
        const s = pulses[k];
        const p = nodes[s.a];
        const q = nodes[s.b];
        s.t += s.speed;
        if (!p || !q || s.t >= 1 || Math.hypot(p.x - q.x, p.y - q.y) > link * 1.2) {
          pulses.splice(k, 1);
          continue;
        }
        const x = p.x + (q.x - p.x) * s.t;
        const y = p.y + (q.y - p.y) * s.t;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 10);
        g.addColorStop(0, rgba(s.hue, 0.9));
        g.addColorStop(1, rgba(s.hue, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const step = () => {
      for (const p of nodes) {
        const dx = mouse.x - p.x;
        const dy = mouse.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 220 && d > 1) {
          p.vx += (dx / d) * 0.004;
          p.vy += (dy / d) * 0.004;
        }
        p.vx *= 0.995;
        p.vy *= 0.995;
        const sp = Math.hypot(p.vx, p.vy);
        if (sp < 0.06) {
          p.vx += (Math.random() - 0.5) * 0.02;
          p.vy += (Math.random() - 0.5) * 0.02;
        }
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -20) p.x = w + 20;
        if (p.x > w + 20) p.x = -20;
        if (p.y < -20) p.y = h + 20;
        if (p.y > h + 20) p.y = -20;
      }
    };

    seed();
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      step();
      draw();
    };
    if (still) draw();
    else raf = requestAnimationFrame(loop);

    const onResize = () => {
      seed();
      if (still) draw();
    };
    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    };
    const onLeave = () => {
      mouse.x = -9999;
      mouse.y = -9999;
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="bg-orb bg-orb-a" />
      <div className="bg-orb bg-orb-b" />
      <div className="bg-orb bg-orb-c" />
      <canvas ref={ref} data-testid="network-backdrop" className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(5,7,10,0.7)_100%)]" />
    </div>
  );
}
