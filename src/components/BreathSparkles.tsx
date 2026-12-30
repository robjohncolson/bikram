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
  fullscreen?: boolean;
  size: number;
}

interface StarColor {
  core: readonly [number, number, number];
  mid: readonly [number, number, number];
  outer: readonly [number, number, number];
}

const STAR_COLORS: readonly StarColor[] = [
  // 0: Ivory starlight
  { core: [255, 253, 244], mid: [255, 238, 198], outer: [255, 214, 150] },
  // 1: Warm gold
  { core: [255, 246, 210], mid: [255, 206, 118], outer: [232, 152, 58] },
  // 2: Rose-peach
  { core: [255, 240, 234], mid: [252, 186, 168], outer: [224, 116, 108] },
  // 3: Pale sapphire
  { core: [238, 246, 255], mid: [164, 206, 255], outer: [102, 152, 235] },
  // 4: Mint-aqua
  { core: [236, 255, 250], mid: [158, 236, 224], outer: [88, 192, 184] },
  // 5: Lavender mist
  { core: [248, 240, 255], mid: [204, 178, 252], outer: [148, 116, 226] },
  // 6: Ember coral
  { core: [255, 236, 214], mid: [248, 156, 98], outer: [216, 96, 48] },
];

const CONSTELLATION_MAX_STARS = 45;
const CONSTELLATION_MAX_DIST = 88;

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
  fullscreen = false,
  size,
}: BreathSparklesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ active, plannedPhase, breathSync, intensity, warmth, fullscreen, size });
  propsRef.current = { active, plannedPhase, breathSync, intensity, warmth, fullscreen, size };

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
      const baseSize = Math.max(80, Math.round(p.size));
      const dimW =
        p.fullscreen && typeof window !== 'undefined'
          ? Math.max(160, Math.round(window.innerWidth))
          : baseSize;
      const dimH =
        p.fullscreen && typeof window !== 'undefined'
          ? Math.max(160, Math.round(window.innerHeight))
          : baseSize;
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const pxW = Math.round(dimW * dpr);
      const pxH = Math.round(dimH * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, dimW, dimH);

      if (prefersReduced) {
        if (
          p.active &&
          p.breathSync === 'aligned' &&
          (p.plannedPhase === 'inhale' || p.plannedPhase === 'exhale' || p.plannedPhase === 'hold')
        ) {
          const cx = dimW / 2;
          const cy = dimH / 2;
          const r = baseSize * (p.plannedPhase === 'inhale' ? 0.42 : p.plannedPhase === 'hold' ? 0.38 : 0.34);
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            const c = STAR_COLORS[i % STAR_COLORS.length].core;
            ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0.78)`;
            drawFourPointStar(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.6 + p.warmth * 0.8);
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
        size: baseSize,
        width: dimW,
        height: dimH,
        wanderBounds: p.fullscreen ? 'viewport' : 'ring',
        active: p.active,
        plannedPhase: p.plannedPhase,
        breathSync: p.breathSync,
        intensity: p.intensity,
        warmth: p.warmth,
      });
      particles = stepped.particles;
      spawnCarry = stepped.spawnCarry;

      // Whisper-faint constellation threads linking nearby nurtured stars
      if (p.fullscreen) {
        const nurturedStars: SparkleParticle[] = [];
        for (const m of particles) {
          if ((m.nurtured ?? 0) >= 0.45 && m.life - m.age > 1.2) {
            nurturedStars.push(m);
            if (nurturedStars.length >= CONSTELLATION_MAX_STARS) break;
          }
        }
        if (nurturedStars.length >= 2) {
          ctx.lineWidth = 0.65;
          for (let i = 0; i < nurturedStars.length; i++) {
            const a = nurturedStars[i];
            for (let j = i + 1; j < nurturedStars.length; j++) {
              const b = nurturedStars[j];
              const dist = Math.hypot(a.x - b.x, a.y - b.y);
              if (dist >= CONSTELLATION_MAX_DIST) continue;
              const lineAlpha =
                0.13 * (1 - dist / CONSTELLATION_MAX_DIST) * Math.min(a.nurtured, b.nurtured);
              if (lineAlpha <= 0.008) continue;
              const ca = STAR_COLORS[(a.colorIdx ?? 0) % STAR_COLORS.length].mid;
              ctx.strokeStyle = `rgba(${ca[0]}, ${ca[1]}, ${ca[2]}, ${lineAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }
      }

      for (const m of particles) {
        const fadeIn = Math.min(1, m.age / 0.35);
        const remaining = Math.max(0, m.life - m.age);
        const fadeOutSpan = Math.min(1.8, m.life * 0.45);
        const fadeOut = fadeOutSpan > 0 ? Math.pow(Math.min(1, remaining / fadeOutSpan), 1.25) : 0;
        const speed = m.twinkleSpeed ?? 4.2;
        const depth = m.twinkleDepth ?? 0.6;
        const wave = 0.5 + 0.5 * Math.sin(now * 0.001 * speed + m.twinklePhase);
        const glint = Math.pow(wave, 4);
        const twinkle = (1 - depth) + depth * (0.65 * wave + 0.35 * glint);
        const alpha = fadeIn * fadeOut * twinkle;
        if (alpha <= 0.01) continue;

        const w = m.warmth ?? 0;
        const nurtured = m.nurtured ?? 0;
        const sizeScale = 0.72 + 0.28 * Math.min(1, remaining / Math.max(0.4, fadeOutSpan));
        const r = m.radius * sizeScale * (p.breathSync === 'counter' ? 0.85 : 1);
        const glowR = r * (3.8 + w * 0.7 + glint * 1.1 + nurtured * 0.5);
        const palette = STAR_COLORS[(m.colorIdx ?? (m.kind === 'inhale' ? 0 : 1)) % STAR_COLORS.length];

        const grad = ctx.createRadialGradient(m.x, m.y, 0.05, m.x, m.y, glowR);
        grad.addColorStop(
          0,
          `rgba(${palette.core[0]}, ${palette.core[1]}, ${palette.core[2]}, ${Math.min(1, alpha * 0.95).toFixed(3)})`,
        );
        grad.addColorStop(
          0.32,
          `rgba(${palette.mid[0]}, ${palette.mid[1]}, ${palette.mid[2]}, ${Math.min(1, alpha * (0.48 + w * 0.14 + nurtured * 0.12)).toFixed(3)})`,
        );
        grad.addColorStop(
          1,
          `rgba(${palette.outer[0]}, ${palette.outer[1]}, ${palette.outer[2]}, 0)`,
        );
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(m.x, m.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        const starR = r * (1.55 + glint * 0.65 + nurtured * 0.45);
        ctx.fillStyle = `rgba(${palette.core[0]}, ${palette.core[1]}, ${palette.core[2]}, ${Math.min(1, alpha * 0.96).toFixed(3)})`;
        drawFourPointStar(ctx, m.x, m.y, starR);

        // Pinpoint white-tinted center for crispness against pure black
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * (0.75 + 0.25 * glint)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, Math.max(0.55, r * 0.34), 0, Math.PI * 2);
        ctx.fill();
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
      className={fullscreen ? 'breath-sparkles breath-sparkles--fullscreen' : 'breath-sparkles'}
      aria-hidden="true"
    />
  );
}
