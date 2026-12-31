import { useEffect, useRef } from 'react';
import type { PhysicalEntropySource } from '../sensors';
import {
  buildCanonicalTree,
  poincareGeodesic,
  travelTransform,
} from './hyperbolicMath';
import type { Complex } from './hyperbolicMath';
import './HyperbolicTree.css';

export interface HyperbolicTreeProps {
  entropy: PhysicalEntropySource;
  plannedPhase: 'inhale' | 'exhale' | 'hold' | 'rest';
  activeNostril: 'left' | 'right' | 'both';
  phaseProgress: number;
  breathSync: 'neutral' | 'aligned' | 'counter';
  liveBpm: number | null;
  breathDraft: number;
  warmth?: number;
  solarize?: number;
  paused?: boolean;
  size?: number;
}

const TREE = buildCanonicalTree(5);

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function easeInOut(t: number): number {
  const x = clamp01(t);
  return (1 - Math.cos(Math.PI * x)) / 2;
}

function mixRgb(
  c0: readonly [number, number, number],
  c1: readonly [number, number, number],
  t: number,
  alpha: number,
): string {
  const k = clamp01(t);
  const r = Math.round(lerp(c0[0], c1[0], k));
  const g = Math.round(lerp(c0[1], c1[1], k));
  const b = Math.round(lerp(c0[2], c1[2], k));
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

// Dark void palette -> solarized Kumbhaka palette
const LINE_BASE: readonly [number, number, number] = [212, 200, 180];
const LINE_SOLAR: readonly [number, number, number] = [44, 34, 68];

const ALIGNED_BASE: readonly [number, number, number] = [245, 194, 114];
const ALIGNED_SOLAR: readonly [number, number, number] = [92, 46, 12];

const COUNTER_BASE: readonly [number, number, number] = [148, 162, 212];
const COUNTER_SOLAR: readonly [number, number, number] = [66, 38, 118];

const NEUTRAL_BASE: readonly [number, number, number] = [238, 228, 210];
const NEUTRAL_SOLAR: readonly [number, number, number] = [30, 22, 46];

const NODE_BASE: readonly [number, number, number] = [248, 240, 224];
const NODE_SOLAR: readonly [number, number, number] = [22, 16, 42];

const PULSE_BASE: readonly [number, number, number] = [255, 228, 172];
const PULSE_SOLAR: readonly [number, number, number] = [110, 52, 16];

function strokeGeodesic(
  ctx: CanvasRenderingContext2D,
  z1: Complex,
  z2: Complex,
  cxPx: number,
  cyPx: number,
  diskR: number,
): void {
  const seg = poincareGeodesic(z1, z2);
  ctx.beginPath();
  // Note: canvas Y points down, so negate math Y
  const x1 = cxPx + z1.x * diskR;
  const y1 = cyPx - z1.y * diskR;
  const x2 = cxPx + z2.x * diskR;
  const y2 = cyPx - z2.y * diskR;

  if (seg.kind === 'line') {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  } else {
    const arcCx = cxPx + seg.cx * diskR;
    const arcCy = cyPx - seg.cy * diskR;
    const arcR = seg.radius * diskR;
    const a1 = Math.atan2(y1 - arcCy, x1 - arcCx);
    const a2 = Math.atan2(y2 - arcCy, x2 - arcCx);
    // In negated-Y canvas coords, anticlockwise flips sign
    ctx.arc(arcCx, arcCy, arcR, a1, a2, !seg.anticlockwise);
  }
  ctx.stroke();
}

/**
 * Poincaré-disk {∞, 3} hyperbolic trivalent tree centerpiece for Nadi Shodhana.
 * Keeps the active vertex anchored at the disk center for Trataka gaze:
 *  - inhale / exhale glide one edge forward along the active nostril branch (left/right)
 *  - hold pauses on the vertex while Kumbhaka solarize shifts the disk palette
 *  - heartbeat (when connected) sends outward pulses and glints a fork during hold/rest
 *  - breathDraft brightens the active edge and drops cleanly when mic is silent or holding
 */
export function HyperbolicTree({
  entropy,
  plannedPhase,
  activeNostril,
  phaseProgress,
  breathSync,
  liveBpm,
  breathDraft,
  warmth = 0,
  solarize = 0,
  paused = false,
  size = 340,
}: HyperbolicTreeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({
    plannedPhase,
    activeNostril,
    phaseProgress,
    breathSync,
    liveBpm,
    breathDraft,
    warmth,
    solarize,
    paused,
  });
  propsRef.current = {
    plannedPhase,
    activeNostril,
    phaseProgress,
    breathSync,
    liveBpm,
    breathDraft,
    warmth,
    solarize,
    paused,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastTs = 0;
    let beatAccum = 0;
    let pulseDepth = -1;
    let glintBranch: 'left' | 'right' = 'left';
    let glintAlpha = 0;
    let shimmer = 0;

    const transformed: Complex[] = TREE.nodes.map((n) => n.z);

    const drawFrame = (ts: number) => {
      const p = propsRef.current;
      const dt = lastTs > 0 ? Math.min(0.08, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;

      if (!p.paused && !reducedMotion) {
        const ent = entropy.step(dt, p.plannedPhase === 'hold' ? 0 : clamp01(p.breathDraft));
        shimmer = shimmer * 0.86 + ent.shimmer * 0.14;

        if (p.liveBpm !== null && p.liveBpm > 0) {
          const beatsPerSec = Math.max(0.5, Math.min(3.0, p.liveBpm / 60));
          beatAccum += dt * beatsPerSec;
          if (beatAccum >= 1) {
            beatAccum -= Math.floor(beatAccum);
            pulseDepth = 0;
            if (p.activeNostril === 'both') {
              glintBranch = ent.flicker >= 0.5 ? 'right' : 'left';
              glintAlpha = 1;
            }
          }
          if (pulseDepth >= 0) {
            pulseDepth += dt * 4.8;
            if (pulseDepth > 5.2) pulseDepth = -1;
          }
        } else {
          beatAccum = 0;
          pulseDepth = -1;
        }
        glintAlpha = Math.max(0, glintAlpha - dt * 1.9);
      }

      const sol = clamp01(p.solarize);
      const warm = clamp01(p.warmth);
      const draft = p.plannedPhase === 'hold' ? 0 : clamp01(p.breathDraft);

      const traveling =
        !reducedMotion &&
        (p.plannedPhase === 'inhale' || p.plannedPhase === 'exhale') &&
        p.activeNostril !== 'both';
      const travelBranch: 'left' | 'right' =
        p.activeNostril === 'right' ? 'right' : 'left';
      const travelProgress = traveling ? easeInOut(p.phaseProgress) : 0;

      for (let i = 0; i < TREE.nodes.length; i++) {
        transformed[i] = traveling
          ? travelTransform(TREE.nodes[i].z, travelBranch, travelProgress)
          : TREE.nodes[i].z;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cxPx = size / 2;
      const cyPx = size / 2;
      const diskR = size * 0.45;

      // Clip cleanly to the Poincaré disk boundary
      ctx.save();
      ctx.beginPath();
      ctx.arc(cxPx, cyPx, diskR, 0, Math.PI * 2);
      ctx.clip();

      // Subtle radial core luminance
      const bgGrad = ctx.createRadialGradient(cxPx, cyPx, 2, cxPx, cyPx, diskR);
      if (sol > 0.01) {
        bgGrad.addColorStop(0, mixRgb(PULSE_BASE, PULSE_SOLAR, sol, 0.08 + warm * 0.06));
        bgGrad.addColorStop(1, mixRgb(LINE_BASE, LINE_SOLAR, sol, 0));
      } else {
        bgGrad.addColorStop(0, mixRgb(NEUTRAL_BASE, NEUTRAL_SOLAR, sol, 0.07 + warm * 0.06));
        bgGrad.addColorStop(1, mixRgb(NEUTRAL_BASE, NEUTRAL_SOLAR, sol, 0));
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, size, size);

      const activeColor =
        p.breathSync === 'aligned'
          ? { c0: ALIGNED_BASE, c1: ALIGNED_SOLAR }
          : p.breathSync === 'counter'
            ? { c0: COUNTER_BASE, c1: COUNTER_SOLAR }
            : { c0: NEUTRAL_BASE, c1: NEUTRAL_SOLAR };

      // Draw tree geodesics (deeper edges quieter)
      for (let i = 0; i < TREE.edges.length; i++) {
        const edge = TREE.edges[i];
        const z1 = transformed[edge.from];
        const z2 = transformed[edge.to];

        const isRootLeft = edge.depth === 1 && edge.rootBranch === 'left';
        const isRootRight = edge.depth === 1 && edge.rootBranch === 'right';
        const isActiveTravel =
          (p.plannedPhase === 'inhale' || p.plannedPhase === 'exhale') &&
          ((p.activeNostril === 'left' && isRootLeft) ||
            (p.activeNostril === 'right' && isRootRight));
        const isGlint =
          p.activeNostril === 'both' &&
          glintAlpha > 0.02 &&
          ((glintBranch === 'left' && isRootLeft) || (glintBranch === 'right' && isRootRight));

        const depthFade = Math.max(0.11, 0.56 - edge.depth * 0.095);
        const pulseBoost =
          pulseDepth >= 0
            ? Math.max(0, 1 - Math.abs(pulseDepth - edge.depth) * 1.15)
            : 0;

        let alpha = depthFade + warm * 0.08 + pulseBoost * 0.42;
        let width = Math.max(0.6, 1.45 - edge.depth * 0.2 + pulseBoost * 0.7);
        let stroke = mixRgb(LINE_BASE, LINE_SOLAR, sol, Math.min(0.95, alpha));

        if (isActiveTravel) {
          alpha = Math.min(1, 0.48 + draft * 0.46 + pulseBoost * 0.22);
          width = 1.85 + draft * 1.15 + pulseBoost * 0.6;
          stroke = mixRgb(activeColor.c0, activeColor.c1, sol, alpha);
        } else if (isGlint) {
          alpha = Math.min(0.95, depthFade + glintAlpha * 0.45);
          width = 1.55 + glintAlpha * 0.55;
          stroke = mixRgb(PULSE_BASE, PULSE_SOLAR, sol, alpha);
        } else if (pulseBoost > 0.15) {
          stroke = mixRgb(PULSE_BASE, PULSE_SOLAR, sol, Math.min(0.92, alpha));
        }

        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        strokeGeodesic(ctx, z1, z2, cxPx, cyPx, diskR);
      }

      // Draw crisp vertices
      for (let i = 0; i < TREE.nodes.length; i++) {
        const node = TREE.nodes[i];
        const z = transformed[i];
        const rNorm = Math.hypot(z.x, z.y);
        if (rNorm > 0.995) continue;

        const px = cxPx + z.x * diskR;
        const py = cyPx - z.y * diskR;
        const pulseBoost =
          pulseDepth >= 0 ? Math.max(0, 1 - Math.abs(pulseDepth - node.depth) * 1.3) : 0;
        const baseR = Math.max(0.8, (2.6 - node.depth * 0.42) * (1 - rNorm * 0.45));
        const nodeAlpha = Math.max(0.16, 0.72 - node.depth * 0.11 + pulseBoost * 0.35 + (node.depth === 1 ? shimmer * 0.1 : 0));

        ctx.fillStyle = mixRgb(NODE_BASE, NODE_SOLAR, sol, Math.min(0.96, nodeAlpha));
        ctx.beginPath();
        ctx.arc(px, py, baseR + pulseBoost * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // Quiet horizon circle ∂D + subtle mic draft halo ticks
      ctx.strokeStyle = mixRgb(LINE_BASE, LINE_SOLAR, sol, 0.24 + warm * 0.1 + draft * 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cxPx, cyPx, diskR, 0, Math.PI * 2);
      ctx.stroke();

      // Still gaze anchor at exact center (0, 0)
      const anchorPulse = pulseDepth >= 0 && pulseDepth < 1.2 ? (1 - pulseDepth / 1.2) * 1.8 : 0;
      const anchorColor =
        p.breathSync === 'aligned'
          ? { c0: ALIGNED_BASE, c1: ALIGNED_SOLAR }
          : p.breathSync === 'counter'
            ? { c0: COUNTER_BASE, c1: COUNTER_SOLAR }
            : { c0: NODE_BASE, c1: NODE_SOLAR };
      ctx.fillStyle = mixRgb(anchorColor.c0, anchorColor.c1, sol, 0.92);
      ctx.beginPath();
      ctx.arc(cxPx, cyPx, 3.1 + anchorPulse + draft * 0.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      if (!p.paused && !reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [entropy, size, paused]);

  return (
    <div className="ht-wrap" style={{ width: size, height: size }}>
      <canvas
        ref={canvasRef}
        className="ht-canvas"
        aria-hidden="true"
        style={{ width: size, height: size }}
      />
    </div>
  );
}
