import { useEffect, useRef } from 'react';
import type { PhysicalEntropySource } from '../sensors';
import {
  HEARTBEAT_WAVE_MAX_AGE,
  buildCanonicalTree,
  createWalkState,
  evalHeartbeatWave,
  heartbeatWaveRadius,
  poincareGeodesic,
  resolveTrailEdges,
  stepWalkState,
  travelTransform,
} from './hyperbolicMath';
import type { Complex, HyperbolicWalkState } from './hyperbolicMath';
import './HyperbolicTree.css';

export interface HyperbolicTreeProps {
  entropy: PhysicalEntropySource;
  plannedPhase: 'inhale' | 'exhale' | 'hold' | 'rest';
  activeNostril: 'left' | 'right' | 'both';
  phaseProgress: number;
  breathSync: 'neutral' | 'aligned' | 'counter';
  liveBpm: number | null;
  breathDraft: number;
  stepKey?: string;
  warmth?: number;
  solarize?: number;
  paused?: boolean;
  size?: number;
  fill?: boolean;
}

const TREE = buildCanonicalTree(6);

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
  stepKey,
  warmth = 0,
  solarize = 0,
  paused = false,
  size = 340,
  fill = false,
}: HyperbolicTreeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const walkStateRef = useRef<HyperbolicWalkState>(createWalkState());
  const effectiveStepKey = stepKey ?? (plannedPhase === 'rest' ? 'idle' : `${plannedPhase}:${activeNostril}`);
  const propsRef = useRef({
    plannedPhase,
    activeNostril,
    phaseProgress,
    breathSync,
    liveBpm,
    breathDraft,
    stepKey: effectiveStepKey,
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
    stepKey: effectiveStepKey,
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
    let beatWaves: number[] = [];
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
            beatWaves.push(0);
            if (beatWaves.length > 3) beatWaves = beatWaves.slice(-3);
            if (p.activeNostril === 'both') {
              glintBranch = ent.flicker >= 0.5 ? 'right' : 'left';
              glintAlpha = 1;
            }
          }
          if (beatWaves.length > 0) {
            beatWaves = beatWaves
              .map((age) => age + dt)
              .filter((age) => age < HEARTBEAT_WAVE_MAX_AGE);
          }
        } else {
          beatAccum = 0;
          beatWaves = [];
        }
        glintAlpha = Math.max(0, glintAlpha - dt * 1.9);
      }

      walkStateRef.current = stepWalkState(walkStateRef.current, {
        stepKey: p.stepKey,
        plannedPhase: p.plannedPhase,
        activeNostril: p.activeNostril,
        phaseProgress: p.phaseProgress,
        paused: p.paused,
      });
      const ws = walkStateRef.current;

      const sol = clamp01(p.solarize);
      const warm = clamp01(p.warmth);
      const draft = p.plannedPhase === 'hold' ? 0 : clamp01(p.breathDraft);

      const traveling = !reducedMotion && ws.activeBranch !== null;
      const travelBranch: 'left' | 'right' = ws.activeBranch ?? 'left';
      const travelProgress = traveling ? easeInOut(ws.activeProgress) : 0;

      for (let i = 0; i < TREE.nodes.length; i++) {
        transformed[i] = traveling
          ? travelTransform(TREE.nodes[i].z, travelBranch, travelProgress)
          : TREE.nodes[i].z;
      }

      const trailMap = resolveTrailEdges(TREE, ws.history);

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

      // Soft blurred radial heartbeat wavefronts flowing continuously from center
      for (let wi = 0; wi < beatWaves.length; wi++) {
        const age = beatWaves[wi];
        const wR = heartbeatWaveRadius(age);
        const ageFade = Math.max(0, 1 - Math.pow(age / HEARTBEAT_WAVE_MAX_AGE, 1.6));
        const innerR = Math.max(0, wR - 0.18) * diskR;
        const outerR = Math.min(1, wR + 0.18) * diskR;
        if (outerR <= innerR + 1) continue;
        const midStop = Math.max(0.05, Math.min(0.95, (wR * diskR - innerR) / (outerR - innerR)));
        const waveGrad = ctx.createRadialGradient(cxPx, cyPx, innerR, cxPx, cyPx, outerR);
        waveGrad.addColorStop(0, mixRgb(PULSE_BASE, PULSE_SOLAR, sol, 0));
        waveGrad.addColorStop(midStop, mixRgb(PULSE_BASE, PULSE_SOLAR, sol, 0.15 * ageFade));
        waveGrad.addColorStop(1, mixRgb(PULSE_BASE, PULSE_SOLAR, sol, 0));
        ctx.fillStyle = waveGrad;
        ctx.fillRect(0, 0, size, size);
      }

      const activeColor =
        p.breathSync === 'aligned'
          ? { c0: ALIGNED_BASE, c1: ALIGNED_SOLAR }
          : p.breathSync === 'counter'
            ? { c0: COUNTER_BASE, c1: COUNTER_SOLAR }
            : { c0: NEUTRAL_BASE, c1: NEUTRAL_SOLAR };

      // Draw tree geodesics with smooth transformed-radius fade, continuous trail, and soft pulse bloom
      for (let i = 0; i < TREE.edges.length; i++) {
        const edge = TREE.edges[i];
        const z1 = transformed[edge.from];
        const z2 = transformed[edge.to];
        const midR = Math.hypot((z1.x + z2.x) * 0.5, (z1.y + z2.y) * 0.5);
        if (midR > 0.995) continue;
        const radialFade = Math.max(0, Math.min(1, (0.985 - midR) / 0.985));

        const isRootLeft = edge.depth === 1 && edge.rootBranch === 'left';
        const isRootRight = edge.depth === 1 && edge.rootBranch === 'right';
        const isActiveTravel =
          ws.activeBranch !== null &&
          edge.depth === 1 &&
          edge.rootBranch === ws.activeBranch;
        const trailHop = trailMap.get(i);
        const trailWeight =
          trailHop !== undefined
            ? Math.max(0, 1 - (trailHop - 1 + travelProgress) * 0.28)
            : 0;
        const isGlint =
          ws.activeBranch === null &&
          p.activeNostril === 'both' &&
          glintAlpha > 0.02 &&
          ((glintBranch === 'left' && isRootLeft) || (glintBranch === 'right' && isRootRight));

        const pulseBoost = evalHeartbeatWave(midR, beatWaves, 0.15);

        let alpha = 0.06 + radialFade * 0.44 + warm * 0.08 + pulseBoost * 0.36;
        let width = 0.55 + radialFade * 0.95 + pulseBoost * 0.55;
        let stroke = mixRgb(LINE_BASE, LINE_SOLAR, sol, Math.min(0.95, alpha));
        let bloomColor = PULSE_BASE;
        let bloomSolar = PULSE_SOLAR;

        if (isActiveTravel) {
          alpha = Math.min(1, 0.48 + draft * 0.46 + pulseBoost * 0.22);
          width = 1.85 + draft * 1.15 + pulseBoost * 0.5;
          stroke = mixRgb(activeColor.c0, activeColor.c1, sol, alpha);
          bloomColor = activeColor.c0;
          bloomSolar = activeColor.c1;
        } else if (trailWeight > 0.02) {
          alpha = Math.min(0.9, Math.max(alpha, 0.24 + trailWeight * 0.36 + pulseBoost * 0.18));
          width = Math.max(width, 1.15 + trailWeight * 0.75 + pulseBoost * 0.35);
          stroke = mixRgb(activeColor.c0, activeColor.c1, sol, alpha);
          bloomColor = activeColor.c0;
          bloomSolar = activeColor.c1;
        } else if (isGlint) {
          alpha = Math.min(0.95, alpha + glintAlpha * 0.45);
          width = Math.max(width, 1.55 + glintAlpha * 0.55);
          stroke = mixRgb(PULSE_BASE, PULSE_SOLAR, sol, alpha);
        } else if (pulseBoost > 0.12) {
          stroke = mixRgb(PULSE_BASE, PULSE_SOLAR, sol, Math.min(0.92, alpha));
        }

        ctx.lineCap = 'round';
        if (pulseBoost > 0.08) {
          ctx.strokeStyle = mixRgb(bloomColor, bloomSolar, sol, pulseBoost * 0.22);
          ctx.lineWidth = width + 5.5 * pulseBoost;
          strokeGeodesic(ctx, z1, z2, cxPx, cyPx, diskR);
        }

        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        strokeGeodesic(ctx, z1, z2, cxPx, cyPx, diskR);
      }

      // Draw vertices with smooth transformed-radius fade (no rim floor) and soft pulse halos
      for (let i = 0; i < TREE.nodes.length; i++) {
        const node = TREE.nodes[i];
        const z = transformed[i];
        const rNorm = Math.hypot(z.x, z.y);
        if (rNorm > 0.995) continue;
        const rFade = Math.max(0, Math.min(1, (0.985 - rNorm) / 0.985));

        const px = cxPx + z.x * diskR;
        const py = cyPx - z.y * diskR;
        const pulseBoost = evalHeartbeatWave(rNorm, beatWaves, 0.13);
        const baseR = 0.7 + rFade * 1.9;
        const nodeAlpha =
          rFade * 0.72 + pulseBoost * 0.35 + (node.depth === 1 ? shimmer * 0.1 * rFade : 0);
        if (nodeAlpha < 0.015) continue;

        if (pulseBoost > 0.12) {
          const outerHaloR = (baseR + 2.5) * 2.1;
          ctx.fillStyle = mixRgb(PULSE_BASE, PULSE_SOLAR, sol, 0.11 * pulseBoost);
          ctx.beginPath();
          ctx.arc(px, py, outerHaloR, 0, Math.PI * 2);
          ctx.fill();

          const midHaloR = (baseR + 1.6) * 1.45;
          ctx.fillStyle = mixRgb(PULSE_BASE, PULSE_SOLAR, sol, 0.2 * pulseBoost);
          ctx.beginPath();
          ctx.arc(px, py, midHaloR, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = mixRgb(NODE_BASE, NODE_SOLAR, sol, Math.min(0.96, nodeAlpha));
        ctx.beginPath();
        ctx.arc(px, py, baseR + pulseBoost * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // Quiet horizon circle ∂D + subtle mic draft halo ticks
      ctx.strokeStyle = mixRgb(LINE_BASE, LINE_SOLAR, sol, 0.24 + warm * 0.1 + draft * 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cxPx, cyPx, diskR, 0, Math.PI * 2);
      ctx.stroke();

      // Still gaze anchor at exact center (0, 0) with soft radial core bloom
      const centerPulse = evalHeartbeatWave(0, beatWaves, 0.18);
      const anchorColor =
        p.breathSync === 'aligned'
          ? { c0: ALIGNED_BASE, c1: ALIGNED_SOLAR }
          : p.breathSync === 'counter'
            ? { c0: COUNTER_BASE, c1: COUNTER_SOLAR }
            : { c0: NODE_BASE, c1: NODE_SOLAR };
      const coreHaloR = 14 + centerPulse * 10 + draft * 4;
      const coreGrad = ctx.createRadialGradient(cxPx, cyPx, 0, cxPx, cyPx, coreHaloR);
      coreGrad.addColorStop(
        0,
        mixRgb(anchorColor.c0, anchorColor.c1, sol, 0.34 + centerPulse * 0.28 + draft * 0.12),
      );
      coreGrad.addColorStop(1, mixRgb(anchorColor.c0, anchorColor.c1, sol, 0));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cxPx, cyPx, coreHaloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = mixRgb(anchorColor.c0, anchorColor.c1, sol, 0.92);
      ctx.beginPath();
      ctx.arc(cxPx, cyPx, 3.1 + centerPulse * 1.1 + draft * 0.9, 0, Math.PI * 2);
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

  const dimStyle = fill ? { width: '100%', height: '100%' } : { width: size, height: size };

  return (
    <div className="ht-wrap" style={dimStyle}>
      <canvas
        ref={canvasRef}
        className="ht-canvas"
        aria-hidden="true"
        style={dimStyle}
      />
    </div>
  );
}
