import { useEffect, useRef } from 'react';
import {
  SPARKLE_DUST_FADE_IN_SEC,
  seededUnit,
  stepSparkles,
} from './sparklesEngine';
import type {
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
  phaseKey?: string;
  paused?: boolean;
  fullscreen?: boolean;
  size: number;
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
const CONSTELLATION_MAX_DIST = 96;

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
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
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

export function BreathSparkles({
  active,
  plannedPhase,
  breathSync,
  intensity = 0.5,
  warmth = 0,
  iridescence = 0,
  solarize = 0,
  phaseKey,
  paused = false,
  fullscreen = false,
  size,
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
    phaseKey,
    paused,
    fullscreen,
    size,
  });
  propsRef.current = {
    active,
    plannedPhase,
    breathSync,
    intensity,
    warmth,
    iridescence,
    solarize,
    phaseKey,
    paused,
    fullscreen,
    size,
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

    let particles: SparkleParticle[] = [];
    let spawnCarry = 0;
    let dust: SparkleDust[] = [];
    let flights: SparkleFlight[] = [];
    let dissolves: SparkleDissolve[] = [];
    let seatSeq = 0;
    let dustSeq = 0;
    let lastAlignedPhaseKey = '';
    let lastAlignedKind: SparkleKind = 'inhale';
    let animTimeSec = 0;
    let iridBlend = 0;
    let solarBlend = 0;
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
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            const palette = theme.starColors[i % theme.starColors.length];
            const baseCol = palette.mid;
            const c = iridBlend > 0.05 ? lerpRgb(baseCol, iridescentRgb(a), iridBlend) : baseCol;
            drawPranaPlusSprite(
              ctx,
              cx + Math.cos(a) * r,
              cy + Math.sin(a) * r,
              2,
              c,
              palette.core,
              centerStructure,
              0.78,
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

      // Layer 1: Crisp 1 px constellation hairlines linking nearby nurtured prana pluses
      if (p.fullscreen) {
        const nurturedStars: SparkleParticle[] = [];
        for (const m of particles) {
          if ((m.nurtured ?? 0) >= 0.45 && m.life - m.age > 1.2) {
            nurturedStars.push(m);
            if (nurturedStars.length >= CONSTELLATION_MAX_STARS) break;
          }
        }
        if (nurturedStars.length >= 2) {
          ctx.lineWidth = 1;
          for (let i = 0; i < nurturedStars.length; i++) {
            const a = nurturedStars[i];
            for (let j = i + 1; j < nurturedStars.length; j++) {
              const b = nurturedStars[j];
              const dist = Math.hypot(a.x - b.x, a.y - b.y);
              if (dist >= CONSTELLATION_MAX_DIST) continue;
              const baseAlpha = solarBlend > 0.45 ? 0.22 : 0.14;
              const lineAlpha =
                baseAlpha * (1 - dist / CONSTELLATION_MAX_DIST) * Math.min(a.nurtured, b.nurtured);
              if (lineAlpha <= 0.01) continue;
              const baseMid = theme.starColors[(a.colorIdx ?? 0) % theme.starColors.length].mid;
              const ca =
                iridBlend > 0.02
                  ? lerpRgb(baseMid, iridescentRgb(animTimeSec * 1.1 + a.twinklePhase), iridBlend)
                  : baseMid;
              const finalCol =
                darkCoreT > 0.05 ? lerpRgb(ca, theme.solarThreadRgb, darkCoreT * 0.55) : ca;
              ctx.strokeStyle = `rgba(${finalCol[0]}, ${finalCol[1]}, ${finalCol[2]}, ${lineAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(Math.round(a.x), Math.round(a.y));
              ctx.lineTo(Math.round(b.x), Math.round(b.y));
              ctx.stroke();
            }
          }
        }
      }

      // Layer 2: Deterministic 1×1 stationary breath-halo dust (live mic hearing breath)
      const dustSize = dpr >= 1.5 ? 2 : 1;
      const dustCol: [number, number, number] = lerpRgb(
        theme.dustDarkRgb,
        theme.dustSolarRgb,
        darkCoreT,
      );
      for (const d of dust) {
        const wave = 0.5 + 0.5 * Math.sin(animTimeSec * d.freq * Math.PI * 2 + d.phase);
        const fadeIn = Math.min(1, d.age / SPARKLE_DUST_FADE_IN_SEC);
        const fadeOut =
          d.dyingAge !== null ? Math.max(0, 1 - (d.dyingAge * 1000) / d.fadeOutMs) : 1;
        const alpha = Math.min(0.9, (0.3 + 0.6 * wave) * fadeIn * fadeOut);
        if (alpha <= 0.02) continue;
        ctx.fillStyle = `rgba(${dustCol[0]}, ${dustCol[1]}, ${dustCol[2]}, ${alpha.toFixed(3)})`;
        ctx.fillRect(Math.round(d.x), Math.round(d.y), dustSize, dustSize);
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

      // Layer 4: Seated OG pixel-plus prana stars
      for (const m of particles) {
        const morphAge = m.morphAge ?? 0.82;
        const morphIn = morphAge < 0.82 ? clamp01((morphAge - 0.18) / 0.64) : 1;
        const fadeIn = Math.min(1, m.age / 0.35) * morphIn;
        if (fadeIn <= 0.01) continue;

        const remaining = Math.max(0, m.life - m.age);
        const fadeOutSpan = Math.min(1.8, m.life * 0.45);
        const fadeOut = fadeOutSpan > 0 ? Math.pow(Math.min(1, remaining / fadeOutSpan), 1.25) : 0;

        // OG sine twinkle in place (2–4 s period on deterministic seats)
        const speed = m.twinkleSpeed ?? 2.2;
        const depth = m.twinkleDepth ?? 0.5;
        const wave = 0.5 + 0.5 * Math.sin(animTimeSec * speed + m.twinklePhase);
        const glint = Math.pow(wave, 4);
        const twinkle = (1 - depth * 0.7) + depth * 0.7 * (0.68 * wave + 0.32 * glint);
        const alpha = Math.min(0.95, fadeIn * fadeOut * twinkle);
        if (alpha <= 0.02) continue;

        const nurtured = m.nurtured ?? 0;
        const greyWash = clamp01(m.greyWash ?? 0);
        const palette =
          theme.starColors[(m.colorIdx ?? (m.kind === 'inhale' ? 0 : 1)) % theme.starColors.length];

        const huePhase = animTimeSec * 1.35 + m.twinklePhase * 1.7 + (m.colorIdx ?? 0) * 0.9;
        const blessBoost = m.kumbhakaBlessed ? Math.max(iridBlend, 0.45) : iridBlend;
        let innerCol =
          blessBoost > 0.02
            ? lerpRgb(palette.outer, iridescentRgb(huePhase + 0.7), blessBoost)
            : ([...palette.outer] as [number, number, number]);
        let outerCol =
          blessBoost > 0.02
            ? lerpRgb(palette.mid, iridescentRgb(huePhase), blessBoost)
            : ([...palette.mid] as [number, number, number]);

        if (greyWash > 0.02) {
          innerCol = lerpRgb(innerCol, greyWashRgb, greyWash);
          outerCol = lerpRgb(outerCol, greyWashRgb, greyWash * 0.92);
        } else if (darkCoreT > 0.05) {
          innerCol = lerpRgb(innerCol, theme.solarInnerRgb, darkCoreT * 0.55);
          outerCol = lerpRgb(outerCol, theme.solarOuterRgb, darkCoreT * 0.45);
        }

        const spritePx = nurtured >= 0.45 || m.kumbhakaBlessed ? 3 : 2;
        drawPranaPlusSprite(ctx, m.x, m.y, spritePx, innerCol, outerCol, centerStructure, alpha);

        // Crisp 1 px diagonal prismatic flecks on high-iridescence glints (zero blur)
        if (blessBoost > 0.25 && glint > 0.55 && greyWash < 0.3) {
          const fleckCol = iridescentRgb(huePhase + 2.2);
          const fleckAlpha = Math.min(0.85, alpha * blessBoost * 0.9);
          const cx = Math.round(m.x - spritePx * 0.5);
          const cy = Math.round(m.y - spritePx * 0.5);
          ctx.fillStyle = `rgba(${fleckCol[0]}, ${fleckCol[1]}, ${fleckCol[2]}, ${fleckAlpha.toFixed(3)})`;
          ctx.fillRect(cx - spritePx, cy - spritePx, 1, 1);
          ctx.fillRect(cx + spritePx * 2 - 1, cy + spritePx * 2 - 1, 1, 1);
        }
      }

      // Layer 5: OG Bauhaus 760 ms 8-pixel orbiting completion flights
      for (const fl of flights) {
        const t = clamp01(fl.elapsedSec / fl.durationSec);
        const eased = 1 - Math.pow(1 - t, 2.2);
        const centerX = fl.startX + (fl.targetX - fl.startX) * eased;
        const centerY = fl.startY + (fl.targetY - fl.startY) * eased;
        const orbitR = (1 - t) * 14;
        const baseColor = theme.starColors[fl.colorIdx % theme.starColors.length].core;
        const col = fl.kumbhaka
          ? iridescentRgb(t * Math.PI * 3 + (fl.seed % 6))
          : darkCoreT > 0.45
            ? lerpRgb(baseColor, theme.solarOuterRgb, darkCoreT * 0.85)
            : baseColor;
        const alpha = t > 0.82 ? (1 - t) / 0.18 : 1;
        const rectSz = fl.kumbhaka ? 3 : 2;
        ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${Math.max(0.05, alpha).toFixed(3)})`;
        for (let i = 0; i < 8; i++) {
          const angle = (i / 8) * Math.PI * 2 + t * Math.PI * 2.5;
          const fx = Math.round(centerX + Math.cos(angle) * orbitR);
          const fy = Math.round(centerY + Math.sin(angle) * orbitR);
          ctx.fillRect(fx, fy, rectSz, rectSz);
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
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
