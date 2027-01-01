import { useEffect, useRef } from 'react';
import type { StarVoiceInput } from '../pacer';
import {
  SPARKLE_DUST_FADE_IN_SEC,
  buildKumbhakaFractal,
  computeTrailStrength,
  evalHopfStarTwinkle,
  evalPursuitSpiralSegments,
  fnv1a32,
  fractalBackboneRgb,
  fractalBranchRgb,
  fractalInversionAmount,
  hopfAngularVelocity,
  projectHopfFiberRing,
  seededUnit,
  stepHoldCharge,
  stepSparkles,
} from './sparklesEngine';
import {
  readPracticeBreathSession,
  writePracticeBreathStars,
} from './practiceBreathSession';
import type {
  FractalCircle,
  FractalSegment,
  KumbhakaFractal,
  SparkleDissolve,
  SparkleDust,
  SparkleFlight,
  SparkleKind,
  SparkleParticle,
  SparklePhase,
  SparkleSync,
} from './sparklesEngine';
import './BreathSparkles.css';

export interface BreathSparklesProps {
  active: boolean;
  plannedPhase: SparklePhase;
  breathSync: SparkleSync;
  intensity?: number;
  warmth?: number;
  iridescence?: number;
  solarize?: number;
  holdTier?: number;
  liveBpm?: number | null;
  phaseKey?: string;
  paused?: boolean;
  fullscreen?: boolean;
  persistSession?: boolean;
  persistHold?: boolean;
  size: number;
  onConstellationChange?: (stars: readonly StarVoiceInput[]) => void;
  triggeredStarKeysRef?: { current: Map<string, number> };
}

interface StarColor {
  core: readonly [number, number, number];
  mid: readonly [number, number, number];
  outer: readonly [number, number, number];
}

interface PranaTheme {
  starColors: readonly StarColor[];
  centerDarkRgb: [number, number, number];
  centerSolarRgb: [number, number, number];
  greyWashRgb: [number, number, number];
  dustDarkRgb: [number, number, number];
  dustSolarRgb: [number, number, number];
  solarInnerRgb: [number, number, number];
  solarOuterRgb: [number, number, number];
  solarThreadRgb: [number, number, number];
  fractalGoldRgb: [number, number, number];
  fractalGoldHiRgb: [number, number, number];
  fractalBlueDeepRgb: [number, number, number];
  fractalBlueMidRgb: [number, number, number];
  fractalBlueHiRgb: [number, number, number];
}

const STAR_COLOR_FALLBACKS: readonly StarColor[] = [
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
const CONSTELLATION_MAX_DIST = 120;

function parseHexToken(
  css: CSSStyleDeclaration | null,
  name: string,
  fallback: readonly [number, number, number],
): [number, number, number] {
  const raw = css?.getPropertyValue(name).trim() ?? '';
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(raw);
  if (!m) return [fallback[0], fallback[1], fallback[2]];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function readPranaTheme(): PranaTheme {
  const css =
    typeof window !== 'undefined' && typeof getComputedStyle === 'function'
      ? getComputedStyle(document.documentElement)
      : null;
  return {
    starColors: STAR_COLOR_FALLBACKS.map((fb, i) => ({
      core: fb.core,
      mid: parseHexToken(css, `--prana-c${i}-mid`, fb.mid),
      outer: parseHexToken(css, `--prana-c${i}-outer`, fb.outer),
    })),
    centerDarkRgb: parseHexToken(css, '--prana-center-dark', [247, 240, 226]),
    centerSolarRgb: parseHexToken(css, '--prana-center-solar', [22, 16, 48]),
    greyWashRgb: parseHexToken(css, '--prana-grey-wash', [138, 138, 138]),
    dustDarkRgb: parseHexToken(css, '--prana-dust-dark', [255, 250, 240]),
    dustSolarRgb: parseHexToken(css, '--prana-dust-solar', [26, 19, 44]),
    solarInnerRgb: parseHexToken(css, '--prana-solar-inner', [64, 38, 128]),
    solarOuterRgb: parseHexToken(css, '--prana-solar-outer', [26, 14, 62]),
    solarThreadRgb: parseHexToken(css, '--prana-solar-thread', [42, 26, 92]),
    fractalGoldRgb: parseHexToken(css, '--fractal-gold', [245, 199, 107]),
    fractalGoldHiRgb: parseHexToken(css, '--fractal-gold-hi', [255, 240, 194]),
    fractalBlueDeepRgb: parseHexToken(css, '--fractal-blue-deep', [29, 78, 216]),
    fractalBlueMidRgb: parseHexToken(css, '--fractal-blue-mid', [56, 189, 248]),
    fractalBlueHiRgb: parseHexToken(css, '--fractal-blue-hi', [224, 242, 254]),
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function starSeedOf(m: SparkleParticle): number {
  return fnv1a32(m.seatKey ?? `${m.colorIdx}:${m.twinklePhase.toFixed(4)}`);
}

function lerpRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  const k = clamp01(t);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function iridescentRgb(phase: number): [number, number, number] {
  const r = Math.round(255 * (0.58 + 0.42 * Math.cos(phase)));
  const g = Math.round(255 * (0.58 + 0.42 * Math.cos(phase + 2.094)));
  const b = Math.round(255 * (0.62 + 0.38 * Math.cos(phase + 4.188)));
  return [r, g, b];
}

/**
 * Luminous prism hues on dark rooms, shifting smoothly into saturated jewel tones
 * (violet / teal / magenta / sapphire) on bright solarized pearl so iridescence pops.
 */
function deepIridescentRgb(phase: number, darkCoreT: number): [number, number, number] {
  const bright = iridescentRgb(phase);
  if (darkCoreT <= 0.02) return bright;
  const jewel: [number, number, number] = [
    Math.round(35 + 120 * (0.5 + 0.5 * Math.cos(phase))),
    Math.round(20 + 95 * (0.5 + 0.5 * Math.cos(phase + 2.094))),
    Math.round(55 + 120 * (0.5 + 0.5 * Math.cos(phase + 4.188))),
  ];
  return lerpRgb(bright, jewel, clamp01(darkCoreT) * 0.92);
}

function rgbStr(c: readonly [number, number, number]): string {
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

/**
 * OG Bauhaus pixel-plus prana sprite (5×5 grid of hard-edged blocks).
 * `px = 2` → 10×10 fresh prana star; `px = 3` → 15×15 matured OG sprite.
 */
function drawPranaPlusSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  px: number,
  innerRgb: readonly [number, number, number],
  outerRgb: readonly [number, number, number],
  centerRgb: readonly [number, number, number],
  alpha: number,
) {
  const cx = Math.round(x - px * 0.5);
  const cy = Math.round(y - px * 0.5);
  ctx.globalAlpha = clamp01(alpha);

  // Inner 4 arm blocks
  ctx.fillStyle = rgbStr(innerRgb);
  ctx.fillRect(cx - px, cy, px, px);
  ctx.fillRect(cx + px, cy, px, px);
  ctx.fillRect(cx, cy - px, px, px);
  ctx.fillRect(cx, cy + px, px, px);

  // Outer 4 arm blocks
  ctx.fillStyle = rgbStr(outerRgb);
  ctx.fillRect(cx - px * 2, cy, px, px);
  ctx.fillRect(cx + px * 2, cy, px, px);
  ctx.fillRect(cx, cy - px * 2, px, px);
  ctx.fillRect(cx, cy + px * 2, px, px);

  // Crisp center structure block (what makes the OG plus read as an instrument mark)
  ctx.fillStyle = rgbStr(centerRgb);
  ctx.fillRect(cx, cy, px, px);

  ctx.globalAlpha = 1;
}

/**
 * Hard-edged pixel-plus with per-arm spectral dispersion so each cardinal arm
 * refracts slightly around the iridescent wheel while keeping zero blur.
 */
function drawIridescentPranaSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  px: number,
  baseInner: readonly [number, number, number],
  baseOuter: readonly [number, number, number],
  centerRgb: readonly [number, number, number],
  alpha: number,
  prism: number,
  huePhase: number,
  darkCoreT: number,
) {
  const cx = Math.round(x - px * 0.5);
  const cy = Math.round(y - px * 0.5);
  ctx.globalAlpha = clamp01(alpha);

  const offsets: readonly (readonly [number, number])[] = [
    [-1, 0], // left
    [1, 0],  // right
    [0, -1], // top
    [0, 1],  // bottom
  ];
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = offsets[i];
    const armPhase = huePhase + i * 0.65;
    const innerCol = lerpRgb(baseInner, deepIridescentRgb(armPhase, darkCoreT), prism);
    const outerCol = lerpRgb(baseOuter, deepIridescentRgb(armPhase + 0.85, darkCoreT), prism);
    ctx.fillStyle = rgbStr(innerCol);
    ctx.fillRect(cx + dx * px, cy + dy * px, px, px);
    ctx.fillStyle = rgbStr(outerCol);
    ctx.fillRect(cx + dx * px * 2, cy + dy * px * 2, px, px);
  }

  ctx.fillStyle = rgbStr(centerRgb);
  ctx.fillRect(cx, cy, px, px);

  ctx.globalAlpha = 1;
}

export function BreathSparkles({
  active,
  plannedPhase,
  breathSync,
  intensity = 0.5,
  warmth = 0,
  iridescence = 0,
  solarize = 0,
  holdTier = 0,
  liveBpm = null,
  phaseKey,
  paused = false,
  fullscreen = false,
  persistSession = false,
  persistHold = false,
  size,
  onConstellationChange,
  triggeredStarKeysRef,
}: BreathSparklesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({
    active,
    plannedPhase,
    breathSync,
    intensity,
    warmth,
    iridescence,
    solarize,
    holdTier,
    liveBpm,
    phaseKey,
    paused,
    fullscreen,
    persistSession,
    persistHold,
    size,
    onConstellationChange,
    triggeredStarKeysRef,
  });
  propsRef.current = {
    active,
    plannedPhase,
    breathSync,
    intensity,
    warmth,
    iridescence,
    solarize,
    holdTier,
    liveBpm,
    phaseKey,
    paused,
    fullscreen,
    persistSession,
    persistHold,
    size,
    onConstellationChange,
    triggeredStarKeysRef,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let theme = readPranaTheme();
    const colorSchemeQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const onSchemeChange = () => {
      theme = readPranaTheme();
    };
    if (colorSchemeQuery) {
      if (typeof colorSchemeQuery.addEventListener === 'function') {
        colorSchemeQuery.addEventListener('change', onSchemeChange);
      } else if (typeof colorSchemeQuery.addListener === 'function') {
        colorSchemeQuery.addListener(onSchemeChange);
      }
    }

    const restored = propsRef.current.persistSession ? readPracticeBreathSession() : null;
    let particles: SparkleParticle[] = restored ? restored.particles.map((p) => ({ ...p })) : [];
    let spawnCarry = restored?.spawnCarry ?? 0;
    let dust: SparkleDust[] = restored ? restored.dust.map((d) => ({ ...d })) : [];
    let flights: SparkleFlight[] = restored ? restored.flights.map((f) => ({ ...f })) : [];
    let dissolves: SparkleDissolve[] = restored ? restored.dissolves.map((d) => ({ ...d })) : [];
    let seatSeq = restored?.seatSeq ?? 0;
    let dustSeq = restored?.dustSeq ?? 0;
    let lastAlignedPhaseKey = restored?.lastAlignedPhaseKey ?? '';
    let lastAlignedKind: SparkleKind = restored?.lastAlignedKind ?? 'inhale';
    let animTimeSec = 0;
    let hopfPsi = 0;
    let iridBlend = 0;
    let solarBlend = 0;
    let holdCharge = restored?.holdCharge ?? 0;
    const trailMap = new Map<string, Array<{ x: number; y: number }>>();
    let trailSampleAccum = 0;
    let activeFractal: KumbhakaFractal | null = null;
    let fractalPhaseKey = '';
    let fractalHoldTier = -1;
    let lastConstellationSig = '';
    let raf = 0;
    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.max(0.004, Math.min(0.08, (now - lastTime) / 1000));
      lastTime = now;

      const p = propsRef.current;
      const targetIrid = clamp01(p.iridescence ?? 0);
      const targetSolar = clamp01(p.solarize ?? 0);
      if (prefersReduced) {
        iridBlend = targetIrid;
        solarBlend = targetSolar;
      } else {
        iridBlend += (targetIrid - iridBlend) * Math.min(1, dt * 1.4);
        solarBlend += (targetSolar - solarBlend) * Math.min(1, dt * 1.2);
      }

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
      ctx.imageSmoothingEnabled = false;

      const darkCoreT = clamp01((solarBlend - 0.45) / 0.55);
      const centerStructure: [number, number, number] = lerpRgb(
        theme.centerDarkRgb,
        theme.centerSolarRgb,
        darkCoreT,
      );

      if (prefersReduced) {
        if (
          p.active &&
          p.breathSync === 'aligned' &&
          (p.plannedPhase === 'inhale' || p.plannedPhase === 'exhale' || p.plannedPhase === 'hold')
        ) {
          const cx = dimW / 2;
          const cy = dimH / 2;
          const r = baseSize * (p.plannedPhase === 'inhale' ? 0.42 : p.plannedPhase === 'hold' ? 0.38 : 0.34);
          const isHold = p.plannedPhase === 'hold';
          const rmPx = isHold ? 3 : 2;
          const rmAlpha = isHold ? 0.94 : 0.78;
          const rmIrid = isHold ? Math.max(iridBlend, 0.5) : iridBlend;
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            const palette = theme.starColors[i % theme.starColors.length];
            const baseCol = palette.mid;
            const c = rmIrid > 0.05 ? lerpRgb(baseCol, deepIridescentRgb(a, darkCoreT), rmIrid) : baseCol;
            drawPranaPlusSprite(
              ctx,
              cx + Math.cos(a) * r,
              cy + Math.sin(a) * r,
              rmPx,
              c,
              palette.core,
              centerStructure,
              rmAlpha,
            );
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
        phaseKey: p.phaseKey,
        paused: p.paused,
        persistHold: p.persistHold,
        kumbhakaBlessed: targetIrid > 0.15,
        dust,
        flights,
        dissolves,
        seatSeq,
        dustSeq,
        lastAlignedPhaseKey,
        lastAlignedKind,
      });
      particles = stepped.particles;
      spawnCarry = stepped.spawnCarry;
      dust = stepped.dust;
      flights = stepped.flights;
      dissolves = stepped.dissolves;
      seatSeq = stepped.seatSeq;
      dustSeq = stepped.dustSeq;
      lastAlignedPhaseKey = stepped.lastAlignedPhaseKey;
      lastAlignedKind = stepped.lastAlignedKind;
      animTimeSec += dt * stepped.motionFactor;
      const activeHoldTier = p.holdTier ?? 0;
      if (!p.paused) {
        const omega = hopfAngularVelocity(p.liveBpm, p.plannedPhase, activeHoldTier);
        const hopfScale = p.plannedPhase === 'hold' ? 1 : Math.max(0.2, stepped.motionFactor);
        hopfPsi += dt * omega * hopfScale;
      }
      holdCharge = stepHoldCharge(holdCharge, {
        active: p.active,
        paused: Boolean(p.paused),
        plannedPhase: p.plannedPhase,
        breathSync: p.breathSync,
        dt,
      });
      const holdUnit = clamp01(holdCharge);

      // Compute the real-time fractal anchored directly on the living stars at Kumbhaka onset
      const holdKey = p.phaseKey ?? 'hold';
      if ((p.active || p.persistHold) && p.plannedPhase === 'hold') {
        if (activeFractal === null || fractalPhaseKey !== holdKey || fractalHoldTier !== activeHoldTier) {
          activeFractal = buildKumbhakaFractal(particles, {
            width: dimW,
            height: dimH,
            seed: fnv1a32(`fractal:${holdKey}:${activeHoldTier}`),
            holdTier: activeHoldTier,
          });
          fractalPhaseKey = holdKey;
          fractalHoldTier = activeHoldTier;
        }
      } else if (holdCharge <= 0.005) {
        activeFractal = null;
        fractalPhaseKey = '';
      }

      // Stars sit calmly at their true coordinates (0 px off fractal vertices during Kumbhaka)
      const renderedStars = particles.map((m) => ({
        m,
        key: m.seatKey ?? `legacy:${m.colorIdx}:${m.twinklePhase.toFixed(4)}`,
        drawX: m.x,
        drawY: m.y,
        seed: starSeedOf(m),
      }));

      // Notify Pure Star Orchestra whenever constellation topology changes
      if (p.onConstellationChange) {
        const sig = renderedStars
          .map((rs) => `${rs.key}:${Math.round(rs.drawX / 16)},${Math.round(rs.drawY / 16)}`)
          .join('|');
        if (sig !== lastConstellationSig) {
          lastConstellationSig = sig;
          p.onConstellationChange(
            renderedStars.map((rs, idx) => ({
              key: rs.key,
              x: rs.drawX,
              y: rs.drawY,
              nx: clamp01(rs.drawX / dimW),
              ny: clamp01(rs.drawY / dimH),
              order: idx,
              nurtured: rs.m.nurtured ?? 0,
            })),
          );
        }
      }

      // Maintain crisp ghost-trail histories (frozen when paused, pruned on expiry)
      const activeKeys = new Set<string>();
      for (const rs of renderedStars) activeKeys.add(rs.key);
      for (const k of trailMap.keys()) {
        if (!activeKeys.has(k)) trailMap.delete(k);
      }
      if (!p.paused) {
        trailSampleAccum += dt;
        if (trailSampleAccum >= 0.032) {
          trailSampleAccum = 0;
          for (const rs of renderedStars) {
            let pts = trailMap.get(rs.key);
            if (!pts) {
              pts = [];
              trailMap.set(rs.key, pts);
            }
            const last = pts[pts.length - 1];
            if (!last || Math.hypot(rs.drawX - last.x, rs.drawY - last.y) >= 0.7) {
              pts.push({ x: rs.drawX, y: rs.drawY });
              if (pts.length > 14) pts.shift();
            }
          }
        }
      }

      // Layer 1: Crisp 1 px constellation hairlines linking nearby nurtured prana pluses
      if (p.fullscreen) {
        const nurturedStars: { star: SparkleParticle; dx: number; dy: number }[] = [];
        for (const rs of renderedStars) {
          if ((rs.m.nurtured ?? 0) >= 0.45 && rs.m.life - rs.m.age > 1.2) {
            nurturedStars.push({ star: rs.m, dx: rs.drawX, dy: rs.drawY });
            if (nurturedStars.length >= CONSTELLATION_MAX_STARS) break;
          }
        }
        if (nurturedStars.length >= 2) {
          ctx.lineWidth = 1;
          for (let i = 0; i < nurturedStars.length; i++) {
            const ea = nurturedStars[i];
            const a = ea.star;
            for (let j = i + 1; j < nurturedStars.length; j++) {
              const eb = nurturedStars[j];
              const b = eb.star;
              const dist = Math.hypot(ea.dx - eb.dx, ea.dy - eb.dy);
              if (dist >= CONSTELLATION_MAX_DIST) continue;
              const baseAlpha = (solarBlend > 0.45 ? 0.22 : 0.14) * (1 + holdUnit * 1.15);
              const lineAlpha = Math.min(
                0.65,
                baseAlpha * (1 - dist / CONSTELLATION_MAX_DIST) * Math.min(a.nurtured, b.nurtured),
              );
              if (lineAlpha <= 0.01) continue;
              const baseMid = theme.starColors[(a.colorIdx ?? 0) % theme.starColors.length].mid;
              const threadIrid = Math.min(
                1,
                Math.max(iridBlend, 0.35 * Math.min(a.nurtured, b.nurtured), holdUnit * 0.85),
              );
              const threadPhase = animTimeSec * 1.15 + a.twinklePhase;
              const ca =
                threadIrid > 0.02
                  ? lerpRgb(baseMid, deepIridescentRgb(threadPhase, darkCoreT), threadIrid)
                  : baseMid;
              const finalCol =
                darkCoreT > 0.05 ? lerpRgb(ca, theme.solarThreadRgb, darkCoreT * 0.38) : ca;
              ctx.strokeStyle = `rgba(${finalCol[0]}, ${finalCol[1]}, ${finalCol[2]}, ${lineAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(Math.round(ea.dx), Math.round(ea.dy));
              ctx.lineTo(Math.round(eb.dx), Math.round(eb.dy));
              ctx.stroke();

              // Crisp twinkling midpoint bead linking blessed, iridescent, or hold-charged pairs
              if ((a.kumbhakaBlessed && b.kumbhakaBlessed) || iridBlend > 0.35 || holdCharge > 0.25) {
                const midWave = 0.5 + 0.5 * Math.sin(animTimeSec * 3.1 + a.twinklePhase + b.twinklePhase);
                const midAlpha = Math.min(0.9, lineAlpha * (1.8 + 1.4 * midWave));
                if (midAlpha > 0.08) {
                  const midSz = holdCharge > 0.7 ? 2 : 1;
                  const midCol = deepIridescentRgb(threadPhase + 1.8, darkCoreT);
                  ctx.fillStyle = `rgba(${midCol[0]}, ${midCol[1]}, ${midCol[2]}, ${midAlpha.toFixed(3)})`;
                  ctx.fillRect(Math.round((ea.dx + eb.dx) * 0.5), Math.round((ea.dy + eb.dy) * 0.5), midSz, midSz);
                }
              }
            }
          }
        }
      }

      // Layer 1.5: Progressive holdTier Kumbhaka fractal with wavefront reveal
      if (activeFractal && holdCharge > 0.01) {
        const inversionT = fractalInversionAmount(p.solarize ?? 0);
        const shimmer = 0.5 + 0.5 * Math.sin(animTimeSec * 2.4);
        const depthStarts: readonly number[] = [0.0, 0.22, 0.52, 0.88];
        const depthMaxAlphas: readonly number[] = [0.24, 0.18, 0.13, 0.09];
        const invBoost = darkCoreT > 0.45 ? 1.22 : 1.0;

        const revealBucket = (depth: number, order: number): number => {
          const d = Math.max(0, Math.min(3, depth));
          const reveal = clamp01((holdCharge - (depthStarts[d] + order * 0.28)) / 0.34);
          if (reveal <= 0.02) return 0;
          return Math.min(4, Math.max(1, Math.ceil(reveal * 4)));
        };

        // Choose live Hopf-breathing pursuit spirals on tier 1, static segments otherwise
        const segSource: readonly FractalSegment[] =
          activeFractal.mode === 'pursuit'
            ? [
                ...activeFractal.segments.filter((s) => s.depth === 0),
                ...evalPursuitSpiralSegments(
                  activeFractal.triangles,
                  0.15 + 0.055 * Math.sin(hopfPsi),
                  6,
                  460,
                ),
              ]
            : activeFractal.segments;

        ctx.lineWidth = 1;
        // Batched segment strokes grouped by (depth, quantized reveal bucket)
        const segBuckets: FractalSegment[][][] = Array.from({ length: 4 }, () => [[], [], [], []]);
        for (const seg of segSource) {
          const b = revealBucket(seg.depth, seg.order);
          if (b === 0) continue;
          const d = Math.max(0, Math.min(3, seg.depth));
          segBuckets[d][b - 1].push(seg);
        }
        for (let d = 0; d < 4; d++) {
          for (let b = 0; b < 4; b++) {
            const list = segBuckets[d][b];
            if (list.length === 0) continue;
            const segAlpha = Math.min(0.48, ((b + 1) / 4) * depthMaxAlphas[d] * invBoost * (1 + holdCharge * 0.35));
            const sample = list[0];
            const angle = Math.atan2(sample.y2 - sample.y1, sample.x2 - sample.x1);
            const fRgb =
              d === 0
                ? fractalBackboneRgb(
                    inversionT,
                    0.35 + 0.45 * shimmer,
                    theme.fractalGoldRgb,
                    theme.fractalGoldHiRgb,
                    theme.fractalBlueDeepRgb,
                    theme.fractalBlueHiRgb,
                  )
                : fractalBranchRgb(
                    inversionT,
                    d,
                    angle,
                    shimmer,
                    theme.fractalBlueMidRgb,
                    theme.fractalBlueHiRgb,
                  );
            ctx.strokeStyle = `rgba(${fRgb[0]}, ${fRgb[1]}, ${fRgb[2]}, ${segAlpha.toFixed(3)})`;
            ctx.lineWidth = d === 0 ? 1.15 + holdCharge * 0.35 : 1;
            ctx.beginPath();
            for (const seg of list) {
              ctx.moveTo(Math.round(seg.x1) + 0.5, Math.round(seg.y1) + 0.5);
              ctx.lineTo(Math.round(seg.x2) + 0.5, Math.round(seg.y2) + 0.5);
            }
            ctx.stroke();
          }
        }

        // Faint 1×1 fractal vertex glints revealing sub-fractal nodes
        for (const v of activeFractal.vertices) {
          const b = revealBucket(v.depth, v.order);
          if (b === 0) continue;
          const d = Math.max(0, Math.min(3, v.depth));
          const vAlpha = Math.min(0.55, ((b + 1) / 4) * depthMaxAlphas[d] * invBoost * 1.45);
          const fRgb = fractalBranchRgb(
            inversionT,
            d,
            v.x * 0.01,
            shimmer,
            theme.fractalBlueMidRgb,
            theme.fractalBlueHiRgb,
          );
          ctx.fillStyle = `rgba(${fRgb[0]}, ${fRgb[1]}, ${fRgb[2]}, ${vAlpha.toFixed(3)})`;
          ctx.fillRect(Math.round(v.x), Math.round(v.y), 1, 1);
        }

        // Apollonian tangent circles batched by (depth, reveal bucket)
        if (activeFractal.circles.length > 0) {
          const circBuckets: FractalCircle[][][] = Array.from({ length: 4 }, () => [[], [], [], []]);
          for (const c of activeFractal.circles) {
            const b = revealBucket(c.depth, c.order);
            if (b === 0) continue;
            const d = Math.max(0, Math.min(3, c.depth));
            circBuckets[d][b - 1].push(c);
          }
          for (let d = 0; d < 4; d++) {
            for (let b = 0; b < 4; b++) {
              const list = circBuckets[d][b];
              if (list.length === 0) continue;
              const cAlpha = Math.min(0.42, ((b + 1) / 4) * depthMaxAlphas[d] * invBoost * 1.05);
              const fRgb = fractalBranchRgb(
                inversionT,
                d,
                animTimeSec,
                shimmer,
                theme.fractalBlueMidRgb,
                theme.fractalBlueHiRgb,
              );
              ctx.strokeStyle = `rgba(${fRgb[0]}, ${fRgb[1]}, ${fRgb[2]}, ${cAlpha.toFixed(3)})`;
              ctx.beginPath();
              for (const c of list) {
                ctx.moveTo(c.cx + c.r, c.cy);
                ctx.arc(c.cx, c.cy, c.r, 0, Math.PI * 2);
              }
              ctx.stroke();
            }
          }
        }

        // IFS Chaos Game 1×1 pixel dust crystallizing inside triangular hulls
        if (activeFractal.dust.length > 0) {
          for (const pt of activeFractal.dust) {
            const b = revealBucket(pt.depth, pt.order);
            if (b === 0) continue;
            const d = Math.max(0, Math.min(3, pt.depth));
            const dustAlpha = Math.min(0.46, ((b + 1) / 4) * depthMaxAlphas[d] * invBoost * 2.1);
            const fRgb = fractalBranchRgb(
              inversionT,
              d,
              pt.x * 0.02,
              shimmer,
              theme.fractalBlueMidRgb,
              theme.fractalBlueHiRgb,
            );
            ctx.fillStyle = `rgba(${fRgb[0]}, ${fRgb[1]}, ${fRgb[2]}, ${dustAlpha.toFixed(3)})`;
            ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
          }
        }

        // Tier 3+: Projected S¹ Hopf Villarceau fiber rings with traveling phase bead
        if (activeFractal.fibers.length > 0) {
          for (const fiber of activeFractal.fibers) {
            const b = revealBucket(fiber.depth, fiber.order);
            if (b === 0) continue;
            const reveal = (b / 4);
            const ring = projectHopfFiberRing(fiber, hopfPsi, { width: dimW, height: dimH });
            if (ring.points.length < 3) continue;
            const depthCue = clamp01(0.55 + ring.avgZ * 0.35);
            const rAlpha = Math.min(0.38, reveal * 0.22 * depthCue * invBoost);
            const fRgb = fractalBackboneRgb(
              inversionT,
              shimmer,
              theme.fractalGoldRgb,
              theme.fractalGoldHiRgb,
              theme.fractalBlueDeepRgb,
              theme.fractalBlueHiRgb,
            );
            ctx.strokeStyle = `rgba(${fRgb[0]}, ${fRgb[1]}, ${fRgb[2]}, ${rAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(ring.points[0].x, ring.points[0].y);
            for (let i = 1; i < ring.points.length; i++) {
              ctx.lineTo(ring.points[i].x, ring.points[i].y);
            }
            ctx.closePath();
            ctx.stroke();

            if (reveal > 0.35) {
              const beadCol = deepIridescentRgb(hopfPsi + fiber.phi, darkCoreT);
              const beadAlpha = Math.min(0.88, reveal * 0.65 * depthCue);
              ctx.fillStyle = `rgba(${beadCol[0]}, ${beadCol[1]}, ${beadCol[2]}, ${beadAlpha.toFixed(3)})`;
              ctx.fillRect(Math.round(ring.bead.x - 1), Math.round(ring.bead.y - 1), 2, 2);
            }
          }
        }
      }

      // Layer 2: Deterministic 1×1 breath-halo dust with subtle render-only micro-drift
      const dustSize = dpr >= 1.5 ? 2 : 1;
      const baseDustCol: [number, number, number] = lerpRgb(
        theme.dustDarkRgb,
        theme.dustSolarRgb,
        darkCoreT,
      );
      for (const d of dust) {
        const wave = 0.5 + 0.5 * Math.sin(animTimeSec * d.freq * Math.PI * 2 + d.phase);
        const fadeIn = Math.min(1, d.age / SPARKLE_DUST_FADE_IN_SEC);
        const fadeOut =
          d.dyingAge !== null ? Math.max(0, 1 - (d.dyingAge * 1000) / d.fadeOutMs) : 1;
        const alpha = Math.min(0.95, (0.32 + 0.63 * wave) * fadeIn * fadeOut);
        if (alpha <= 0.02) continue;
        const driftX = Math.sin(animTimeSec * d.freq * 1.4 + d.phase) * 2.2;
        const driftY = Math.cos(animTimeSec * d.freq * 1.1 + d.phase * 1.7) * 2.2;
        const dustCol =
          iridBlend > 0.15
            ? lerpRgb(
                baseDustCol,
                deepIridescentRgb(animTimeSec * 1.6 + d.phase, darkCoreT),
                Math.min(0.75, iridBlend * 0.85),
              )
            : baseDustCol;
        ctx.fillStyle = `rgba(${dustCol[0]}, ${dustCol[1]}, ${dustCol[2]}, ${alpha.toFixed(3)})`;
        ctx.fillRect(Math.round(d.x + driftX), Math.round(d.y + driftY), dustSize, dustSize);
      }

      // Layer 3: OG 420 ms pixel-fragment dissolve on expired counter/rest stars
      const greyWashRgb = theme.greyWashRgb;
      for (const dis of dissolves) {
        const t = clamp01(dis.elapsedSec / dis.durationSec);
        const fade = 1 - t;
        if (fade <= 0.02) continue;
        drawPranaPlusSprite(
          ctx,
          dis.x,
          dis.y,
          dis.scale,
          greyWashRgb,
          greyWashRgb,
          centerStructure,
          fade * 0.72,
        );
        ctx.fillStyle = `rgba(${greyWashRgb[0]}, ${greyWashRgb[1]}, ${greyWashRgb[2]}, ${(fade * 0.9).toFixed(3)})`;
        for (let i = 0; i < 10; i++) {
          const angle = seededUnit(dis.seed, i * 3) * Math.PI * 2 + t * (seededUnit(dis.seed, i * 3 + 1) - 0.5) * 2.4;
          const speed = 14 + seededUnit(dis.seed, i * 3 + 2) * 28;
          const dist = speed * t;
          const fragSz = seededUnit(dis.seed, 40 + i) > 0.5 ? 2 : 1;
          ctx.fillRect(
            Math.round(dis.x + Math.cos(angle) * dist),
            Math.round(dis.y + Math.sin(angle) * dist),
            fragSz,
            fragSz,
          );
        }
      }

      // Layer 3.5: Crisp pixel star ghost trails (long while wandering, retracting during Kumbhaka)
      for (const rs of renderedStars) {
        const pts = trailMap.get(rs.key);
        if (!pts || pts.length < 2) continue;
        const m = rs.m;
        const greyWash = clamp01(m.greyWash ?? 0);
        const strength = computeTrailStrength(holdCharge, greyWash);
        const visibleCount = Math.round(pts.length * strength);
        if (visibleCount < 2) continue;

        const baseMid = theme.starColors[(m.colorIdx ?? 0) % theme.starColors.length].mid;
        const baseIrid = Math.max(iridBlend, (m.nurtured ?? 0) * 0.35, m.kumbhakaBlessed ? 0.5 : 0);
        const hueBase = animTimeSec * 1.45 + m.twinklePhase * 1.7 + (m.colorIdx ?? 0) * 0.9;
        const startIdx = pts.length - visibleCount;

        for (let i = startIdx; i < pts.length; i++) {
          const pt = pts[i];
          const frac = (i - startIdx + 1) / visibleCount; // 0..1 oldest -> newest
          const trailAlpha = Math.min(0.7, frac * frac * 0.58 * strength);
          if (trailAlpha <= 0.03) continue;
          const col =
            baseIrid > 0.05
              ? lerpRgb(baseMid, deepIridescentRgb(hueBase - (1 - frac) * 2.2, darkCoreT), baseIrid)
              : darkCoreT > 0.1
                ? lerpRgb(baseMid, theme.solarInnerRgb, darkCoreT * 0.6)
                : baseMid;
          if (frac > 0.68) {
            drawPranaPlusSprite(ctx, pt.x, pt.y, 1, col, col, col, trailAlpha);
          } else if (frac > 0.35) {
            ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${trailAlpha.toFixed(3)})`;
            ctx.fillRect(Math.round(pt.x - 1), Math.round(pt.y - 1), 2, 2);
          } else {
            ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${trailAlpha.toFixed(3)})`;
            ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
          }
        }
      }

      // Layer 4: Calm pixel-plus prana stars with coherent Hopf fibration twinkle & spectral dispersion
      for (const rs of renderedStars) {
        const m = rs.m;
        const drawX = rs.drawX;
        const drawY = rs.drawY;
        const morphAge = m.morphAge ?? 0.82;
        const morphIn = morphAge < 0.82 ? clamp01((morphAge - 0.18) / 0.64) : 1;
        const fadeIn = Math.min(1, m.age / 0.35) * morphIn;
        if (fadeIn <= 0.01) continue;

        const remaining = Math.max(0, m.life - m.age);
        const fadeOutSpan = Math.min(1.8, m.life * 0.45);
        const fadeOut = fadeOutSpan > 0 ? Math.pow(Math.min(1, remaining / fadeOutSpan), 1.25) : 0;

        // Global coherent Hopf fibration (S³ → S²) wave sweeps across nested Clifford tori
        const hopf = evalHopfStarTwinkle({
          x: drawX,
          y: drawY,
          width: dimW,
          height: dimH,
          psi: hopfPsi,
          holdCharge,
          holdTier: activeHoldTier,
        });
        const glint = hopf.glint;
        const twinkle = clamp01(
          (1 - hopf.depth) * 0.78 + hopf.depth * (0.28 + 0.72 * hopf.wave) + 0.36 * hopf.glint,
        );
        const alpha = Math.min(1, fadeIn * fadeOut * twinkle * (1 + holdUnit * 0.12));
        if (alpha <= 0.02) continue;

        const nurtured = m.nurtured ?? 0;
        const greyWash = clamp01(m.greyWash ?? 0);
        const palette =
          theme.starColors[(m.colorIdx ?? (m.kind === 'inhale' ? 0 : 1)) % theme.starColors.length];

        const huePhase = hopf.huePhase + (m.colorIdx ?? 0) * 0.18;
        const ambientIrid = Math.min(0.45, nurtured * 0.26 + (m.warmth ?? 0) * 0.24);
        const holdIridBoost =
          holdCharge > 0.02 && greyWash < 0.3
            ? clamp01(0.32 * holdUnit + 0.68 * holdUnit * holdUnit)
            : 0;
        const blessBoost = Math.min(
          1,
          Math.max(iridBlend, ambientIrid, m.kumbhakaBlessed ? 0.58 : 0, holdIridBoost),
        );

        let innerCol: [number, number, number] = [...palette.outer];
        let outerCol: [number, number, number] = [...palette.mid];
        if (greyWash > 0.02) {
          innerCol = lerpRgb(innerCol, greyWashRgb, greyWash);
          outerCol = lerpRgb(outerCol, greyWashRgb, greyWash * 0.92);
        } else if (darkCoreT > 0.05) {
          innerCol = lerpRgb(innerCol, theme.solarInnerRgb, darkCoreT * 0.5);
          outerCol = lerpRgb(outerCol, theme.solarOuterRgb, darkCoreT * 0.4);
        }

        const centerGlow = Math.max(
          glint > 0.6 ? (glint - 0.6) * 1.8 : 0,
          holdUnit > 0.35 ? (holdUnit - 0.35) * 0.85 : 0,
        );
        const spriteCenter =
          centerGlow > 0 && greyWash < 0.3
            ? lerpRgb(
                centerStructure,
                darkCoreT > 0.45 ? theme.solarOuterRgb : palette.core,
                clamp01(centerGlow),
              )
            : centerStructure;

        // Calm, crisp mobile-friendly sprite size (no chaotic enlargement)
        const spritePx = nurtured >= 0.45 || m.kumbhakaBlessed ? 3 : 2;
        if (blessBoost > 0.12 && greyWash < 0.35) {
          drawIridescentPranaSprite(
            ctx,
            drawX,
            drawY,
            spritePx,
            innerCol,
            outerCol,
            spriteCenter,
            alpha,
            blessBoost,
            huePhase,
            darkCoreT,
          );
        } else {
          drawPranaPlusSprite(ctx, drawX, drawY, spritePx, innerCol, outerCol, spriteCenter, alpha);
        }

        const cx = Math.round(drawX - spritePx * 0.5);
        const cy = Math.round(drawY - spritePx * 0.5);

        // Delicate cardinal glint tip flares driven by the Hopf fiber glint
        if (glint > 0.42 && greyWash < 0.3) {
          const tipSz = Math.max(1, spritePx - 1);
          const tipOffset = spritePx * 3;
          const tipCol =
            blessBoost > 0.15
              ? deepIridescentRgb(huePhase + 1.1, darkCoreT)
              : darkCoreT > 0.45
                ? theme.solarInnerRgb
                : palette.core;
          const tipAlpha = clamp01(alpha * glint);
          const pad = Math.floor((spritePx - tipSz) * 0.5);
          ctx.fillStyle = `rgba(${tipCol[0]}, ${tipCol[1]}, ${tipCol[2]}, ${tipAlpha.toFixed(3)})`;
          ctx.fillRect(cx - tipOffset + pad, cy + pad, tipSz, tipSz);
          ctx.fillRect(cx + tipOffset + pad, cy + pad, tipSz, tipSz);
          ctx.fillRect(cx + pad, cy - tipOffset + pad, tipSz, tipSz);
          ctx.fillRect(cx + pad, cy + tipOffset + pad, tipSz, tipSz);
        }

        // Refined 4-corner prismatic satellites pulsing gently with the twinkle
        if (blessBoost > 0.18 && glint > 0.32 && greyWash < 0.3) {
          const fleckSz = blessBoost > 0.55 ? 2 : 1;
          const reach = spritePx + Math.round(glint * 2);
          const fleckAlpha = Math.min(0.9, alpha * Math.max(0.45, blessBoost) * (0.65 + 0.35 * glint));
          const corners: readonly (readonly [number, number])[] = [
            [cx - reach, cy - reach],
            [cx + spritePx + reach - fleckSz, cy - reach],
            [cx - reach, cy + spritePx + reach - fleckSz],
            [cx + spritePx + reach - fleckSz, cy + spritePx + reach - fleckSz],
          ];
          for (let k = 0; k < 4; k++) {
            const fc = deepIridescentRgb(huePhase + k * 1.57, darkCoreT);
            ctx.fillStyle = `rgba(${fc[0]}, ${fc[1]}, ${fc[2]}, ${fleckAlpha.toFixed(3)})`;
            ctx.fillRect(corners[k][0], corners[k][1], fleckSz, fleckSz);
          }
        }

        // Subtle 1 px chromatic diffraction fringe adjacent to outer tips on high iridescence
        if (blessBoost > 0.45 && greyWash < 0.25) {
          const diffAlpha = clamp01(0.35 * blessBoost * twinkle);
          if (diffAlpha > 0.04) {
            const dcA = deepIridescentRgb(huePhase + 2.4, darkCoreT);
            const dcB = deepIridescentRgb(huePhase + 4.4, darkCoreT);
            ctx.fillStyle = `rgba(${dcA[0]}, ${dcA[1]}, ${dcA[2]}, ${diffAlpha.toFixed(3)})`;
            ctx.fillRect(cx - spritePx * 2, cy - 1, 1, 1);
            ctx.fillRect(cx + spritePx * 3 - 1, cy + spritePx, 1, 1);
            ctx.fillStyle = `rgba(${dcB[0]}, ${dcB[1]}, ${dcB[2]}, ${diffAlpha.toFixed(3)})`;
            ctx.fillRect(cx - 1, cy + spritePx * 3 - 1, 1, 1);
            ctx.fillRect(cx + spritePx, cy - spritePx * 2, 1, 1);
          }
        }

        // 1:1 audio-trigger pulse ring when this star fires its orchestra voice
        const trigMap = p.triggeredStarKeysRef?.current;
        const trigMs = trigMap?.get(rs.key);
        if (trigMs !== undefined && trigMap) {
          const elapsedMs = now - trigMs;
          if (elapsedMs >= 0 && elapsedMs < 360) {
            const pulseT = elapsedMs / 360;
            const pulseFade = (1 - pulseT) * (1 - pulseT);
            const pAlpha = clamp01(pulseFade * 0.9);
            const pDist = spritePx * 2 + 2 + 14 * pulseT;
            const pCol =
              blessBoost > 0.1
                ? deepIridescentRgb(hopf.huePhase + 1.2, darkCoreT)
                : darkCoreT > 0.45
                  ? theme.solarOuterRgb
                  : palette.core;
            const centerX = Math.round(drawX);
            const centerY = Math.round(drawY);
            ctx.fillStyle = `rgba(${pCol[0]}, ${pCol[1]}, ${pCol[2]}, ${pAlpha.toFixed(3)})`;
            ctx.fillRect(Math.round(centerX - pDist - 1), centerY - 1, 2, 2);
            ctx.fillRect(Math.round(centerX + pDist - 1), centerY - 1, 2, 2);
            ctx.fillRect(centerX - 1, Math.round(centerY - pDist - 1), 2, 2);
            ctx.fillRect(centerX - 1, Math.round(centerY + pDist - 1), 2, 2);
            const diag = pDist * 0.72;
            ctx.fillRect(Math.round(centerX - diag), Math.round(centerY - diag), 1, 1);
            ctx.fillRect(Math.round(centerX + diag), Math.round(centerY - diag), 1, 1);
            ctx.fillRect(Math.round(centerX - diag), Math.round(centerY + diag), 1, 1);
            ctx.fillRect(Math.round(centerX + diag), Math.round(centerY + diag), 1, 1);
          } else if (elapsedMs >= 420) {
            trigMap.delete(rs.key);
          }
        }
      }

      // Layer 5: OG Bauhaus 760 ms 8-pixel orbiting completion flights with shimmering trails
      for (const fl of flights) {
        const t = clamp01(fl.elapsedSec / fl.durationSec);
        const baseColor = theme.starColors[fl.colorIdx % theme.starColors.length].core;
        const rectSz = fl.kumbhaka ? 3 : 2;
        for (let step = 2; step >= 0; step--) {
          const tEcho = Math.max(0, t - step * 0.045);
          if (step > 0 && tEcho <= 0) continue;
          const eased = 1 - Math.pow(1 - tEcho, 2.2);
          const centerX = fl.startX + (fl.targetX - fl.startX) * eased;
          const centerY = fl.startY + (fl.targetY - fl.startY) * eased;
          const orbitR = (1 - tEcho) * 14;
          const col = fl.kumbhaka
            ? deepIridescentRgb(tEcho * Math.PI * 3.4 + (fl.seed % 6), darkCoreT)
            : darkCoreT > 0.45
              ? lerpRgb(baseColor, theme.solarOuterRgb, darkCoreT * 0.85)
              : step > 0
                ? lerpRgb(baseColor, deepIridescentRgb(tEcho * 4 + fl.seed, darkCoreT), 0.35)
                : baseColor;
          const baseAlpha = t > 0.82 ? (1 - t) / 0.18 : 1;
          const echoFade = step === 0 ? 1 : step === 1 ? 0.52 : 0.24;
          const echoSz = step === 2 ? Math.max(1, rectSz - 1) : rectSz;
          const alpha = Math.max(0.05, baseAlpha * echoFade);
          ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${alpha.toFixed(3)})`;
          for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * Math.PI * 2 + tEcho * Math.PI * 2.5;
            const fx = Math.round(centerX + Math.cos(angle) * orbitR);
            const fy = Math.round(centerY + Math.sin(angle) * orbitR);
            ctx.fillRect(fx, fy, echoSz, echoSz);
          }
        }
      }

      if (p.persistSession) {
        writePracticeBreathStars({
          particles,
          spawnCarry,
          dust,
          flights,
          dissolves,
          seatSeq,
          dustSeq,
          lastAlignedPhaseKey,
          lastAlignedKind,
          holdCharge,
        });
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      if (propsRef.current.persistSession) {
        writePracticeBreathStars({
          particles,
          spawnCarry,
          dust,
          flights,
          dissolves,
          seatSeq,
          dustSeq,
          lastAlignedPhaseKey,
          lastAlignedKind,
          holdCharge,
        });
      }
      propsRef.current.onConstellationChange?.([]);
      if (colorSchemeQuery) {
        if (typeof colorSchemeQuery.removeEventListener === 'function') {
          colorSchemeQuery.removeEventListener('change', onSchemeChange);
        } else if (typeof colorSchemeQuery.removeListener === 'function') {
          colorSchemeQuery.removeListener(onSchemeChange);
        }
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={fullscreen ? 'breath-sparkles breath-sparkles--fullscreen' : 'breath-sparkles'}
      aria-hidden="true"
    />
  );
}
