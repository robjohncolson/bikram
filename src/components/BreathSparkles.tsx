import { useEffect, useRef } from 'react';
import { stepSparkles } from './sparklesEngine';
import type { SparkleParticle, SparklePhase, SparkleSync } from './sparklesEngine';
import './BreathSparkles.css';

export interface BreathSparklesProps {
  active: boolean;
  plannedPhase: SparklePhase;
  breathSync: SparkleSync;
  intensity?: number;
  warmth?: number;
  size: number;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
) {
  const inner = r * 0.28;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + inner, y - inner);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + inner, y + inner);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - inner, y + inner);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - inner, y - inner);
  ctx.closePath();
  ctx.fill();
}

export function BreathSparkles({
  active,
  plannedPhase,
  breathSync,
  intensity = 0.5,
  warmth = 0,
  size,
}: BreathSparklesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ active, plannedPhase, breathSync, intensity, warmth, size });
  propsRef.current = { active, plannedPhase, breathSync, intensity, warmth, size };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let particles: SparkleParticle[] = [];
    let spawnCarry = 0;
    let raf = 0;
    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.max(0.004, Math.min(0.08, (now - lastTime) / 1000));
      lastTime = now;

      const p = propsRef.current;
      const dim = Math.max(80, Math.round(p.size));
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const px = Math.round(dim * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, dim, dim);

      if (prefersReduced) {
        if (
          p.active &&
          p.breathSync === 'aligned' &&
          (p.plannedPhase === 'inhale' || p.plannedPhase === 'exhale' || p.plannedPhase === 'hold')
        ) {
          const cx = dim / 2;
          const cy = dim / 2;
          const r = dim * (p.plannedPhase === 'inhale' ? 0.42 : p.plannedPhase === 'hold' ? 0.38 : 0.34);
          ctx.fillStyle =
            p.plannedPhase === 'exhale'
              ? 'rgba(255, 198, 130, 0.72)'
              : 'rgba(255, 244, 206, 0.72)';
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            drawFourPointStar(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3.6 + p.warmth * 0.8);
          }
        }
        ctx.restore();
        raf = requestAnimationFrame(render);
        return;
      }

      const stepped = stepSparkles({
        particles,
        spawnCarry,
        dt,
        size: dim,
        active: p.active,
        plannedPhase: p.plannedPhase,
        breathSync: p.breathSync,
        intensity: p.intensity,
        warmth: p.warmth,
      });
      particles = stepped.particles;
      spawnCarry = stepped.spawnCarry;

      for (const m of particles) {
        const fadeIn = Math.min(1, m.age / 0.35);
        const remaining = Math.max(0, m.life - m.age);
        const fadeOutSpan = Math.min(1.8, m.life * 0.45);
        const fadeOut = fadeOutSpan > 0 ? Math.pow(Math.min(1, remaining / fadeOutSpan), 1.25) : 0;
        const twinkle = 0.72 + 0.28 * Math.sin(now * 0.008 + m.twinklePhase);
        const alpha = fadeIn * fadeOut * twinkle;
        if (alpha <= 0.01) continue;

        const w = m.warmth ?? 0;
        const sizeScale = 0.72 + 0.28 * Math.min(1, remaining / Math.max(0.4, fadeOutSpan));
        const r = m.radius * sizeScale * (p.breathSync === 'counter' ? 0.85 : 1);
        const glowR = r * (3.4 + w * 0.7);
        const grad = ctx.createRadialGradient(m.x, m.y, 0.1, m.x, m.y, glowR);
        if (m.kind === 'inhale') {
          grad.addColorStop(0, `rgba(255, 250, 224, ${(alpha * 0.95).toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(255, 228, 164, ${Math.min(1, alpha * (0.45 + w * 0.15)).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 210, 130, 0)');
        } else {
          grad.addColorStop(0, `rgba(255, 240, 212, ${(alpha * 0.95).toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(244, 158, 96, ${Math.min(1, alpha * (0.5 + w * 0.16)).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(220, 112, 54, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(m.x, m.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle =
          m.kind === 'inhale'
            ? `rgba(255, 252, 238, ${(alpha * 0.92).toFixed(3)})`
            : `rgba(255, 236, 206, ${(alpha * 0.9).toFixed(3)})`;
        drawFourPointStar(ctx, m.x, m.y, r * 1.45);
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="breath-sparkles"
      aria-hidden="true"
    />
  );
}
