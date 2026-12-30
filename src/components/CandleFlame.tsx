import { useEffect, useRef } from 'react';
import type { PhysicalEntropySource } from '../sensors';
import './CandleFlame.css';

export interface CandleFlameProps {
  entropy: PhysicalEntropySource;
  plannedPhase: 'inhale' | 'exhale' | 'hold' | 'rest';
  activeNostril: 'left' | 'right' | 'both';
  phaseProgress: number;
  breathSync: 'neutral' | 'aligned' | 'counter';
  liveBpm: number | null;
  breathDraft: number;
  warmth?: number;
  solarize?: number;
  bareFlame?: boolean;
  paused?: boolean;
  size?: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function mixRgba(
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

function easeInOut(t: number): number {
  const x = clamp01(t);
  return (1 - Math.cos(Math.PI * x)) / 2;
}

/**
 * Trace an organic, slightly asymmetric candle flame teardrop with subtle
 * windward tightening and leeward billowing so the silhouette feels fluid.
 */
function traceFlamePath(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  width: number,
  height: number,
  leanX: number,
  tipX: number,
  ripple: number,
  widthScale = 1,
  heightScale = 1,
): void {
  const w = width * widthScale;
  const h = height * heightScale;
  const topY = baseY - h;
  const shift = leanX * 0.28;
  // Windward cheek pulls slightly flatter while leeward cheek billows fuller
  const leftBillow = 1.0 + Math.max(-0.18, Math.min(0.24, -leanX * 0.012 + ripple * 0.08));
  const rightBillow = 1.0 + Math.max(-0.18, Math.min(0.24, leanX * 0.012 - ripple * 0.08));
  const waistShift = leanX * 0.36;

  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.bezierCurveTo(
    baseX - w * 1.18 * leftBillow + shift * 0.35,
    baseY - h * 0.16,
    baseX + waistShift - w * 0.86 * leftBillow + ripple * w * 0.12,
    baseY - h * 0.62,
    tipX,
    topY,
  );
  ctx.bezierCurveTo(
    baseX + waistShift + w * 0.86 * rightBillow + ripple * w * 0.12,
    baseY - h * 0.62,
    baseX + w * 1.18 * rightBillow + shift * 0.35,
    baseY - h * 0.16,
    baseX,
    baseY,
  );
  ctx.closePath();
}

/**
 * High-DPI procedural Trataka candle flame driven by real physical entropy
 * (hardware RNG, microphone turbulence, accelerometer tilt, and HR packet jitter).
 * Also renders unmistakable expanding heartbeat pulse rings and peripheral
 * left/right nostril flow arcs so gaze stays anchored on the flame core.
 */
export function CandleFlame({
  entropy,
  plannedPhase,
  activeNostril,
  phaseProgress,
  breathSync,
  liveBpm,
  breathDraft,
  warmth = 0,
  solarize = 0,
  bareFlame = false,
  paused = false,
  size = 320,
}: CandleFlameProps) {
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
    bareFlame,
    paused,
    size,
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
    bareFlame,
    paused,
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

    let raf = 0;
    let lastTime = performance.now();
    let timeSec = 0;
    let beatPhase = 0;
    let syncBlend = 0; // -1 counter (cool blue) .. 0 neutral .. +1 aligned (warm ember)
    let breathSwell = 0.5;
    let warmthBlend = 0;
    let solarBlend = 0;

    const render = (now: number) => {
      const dt = Math.max(0.004, Math.min(0.08, (now - lastTime) / 1000));
      lastTime = now;

      const p = propsRef.current;
      const isStatic = prefersReduced || p.paused;
      if (!isStatic) {
        timeSec += dt;
      }

      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const px = Math.round(p.size * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, p.size, p.size);

      const cx = p.size / 2;
      const baseY = p.size * 0.68;
      const flameCenterY = p.size * 0.5;

      // Smoothly blend breath-sync hue state & progressive Sabattier solarization
      const targetSync = p.breathSync === 'aligned' ? 1 : p.breathSync === 'counter' ? -1 : 0;
      syncBlend += (targetSync - syncBlend) * Math.min(1, dt * 4.5);
      const targetWarmth = p.paused ? 0 : clamp01(p.warmth ?? 0);
      warmthBlend += (targetWarmth - warmthBlend) * Math.min(1, dt * 1.6);
      const targetSolar = clamp01(p.solarize ?? 0);
      if (prefersReduced) solarBlend = targetSolar;
      else solarBlend += (targetSolar - solarBlend) * Math.min(1, dt * 0.9);
      const s = solarBlend;

      // Smoothly swell aura with planned inhale/exhale/hold
      const easedProg = easeInOut(p.phaseProgress);
      const targetSwell =
        p.plannedPhase === 'inhale'
          ? 0.25 + easedProg * 0.75
          : p.plannedPhase === 'exhale'
            ? 1.0 - easedProg * 0.75
            : p.plannedPhase === 'hold'
              ? 1.0
              : 0.35;
      breathSwell += (targetSwell - breathSwell) * Math.min(1, dt * 6);

      // Advance live heart-rate beat phase
      const validBpm = p.liveBpm !== null && p.liveBpm >= 35 && p.liveBpm <= 220 ? p.liveBpm : null;
      let beatFlash = 0;
      if (validBpm !== null && !isStatic) {
        beatPhase = (beatPhase + (dt * validBpm) / 60) % 1;
        // Double-peaked organic lub-dub brightness envelope
        const lub = Math.exp(-Math.pow((beatPhase - 0.08) / 0.09, 2));
        const dub = 0.55 * Math.exp(-Math.pow((beatPhase - 0.28) / 0.1, 2));
        beatFlash = Math.min(1, lub + dub);
      }

      // Entropy forces (frozen gently if reduced motion or paused)
      const forces = isStatic
        ? { draftX: 0, flicker: 0.5, tipCurl: 0, shimmer: 0.5, activeSources: [] }
        : entropy.step(dt, p.breathDraft);

      // Compute flame geometry up front so atmospheric glow tracks the flame lean
      const flameH =
        p.size * (0.285 + breathSwell * 0.095 + forces.flicker * 0.075 + beatFlash * 0.024);
      const flameW = p.size * (0.07 + forces.flicker * 0.017);
      const ripple = isStatic
        ? 0
        : (Math.sin(timeSec * 6.8) * 0.55 + Math.sin(timeSec * 11.4 + 1.3) * 0.45) *
          (0.35 + forces.shimmer * 0.65);
      const leanX = forces.draftX * p.size * 0.09;
      const flameBaseY = baseY - 5;
      const tipX = cx + leanX * 1.15 + forces.tipCurl * p.size * 0.095 + ripple * p.size * 0.008;
      const tipY = flameBaseY - flameH;

      // 1. Dynamic two-layer atmospheric glow — follows the flame's lean organically
      const k = Math.max(0, syncBlend);
      const glowX = cx + leanX * 0.3;
      const glowY = baseY - 12 - flameH * 0.48;
      const haloRadius = Math.max(
        2,
        p.size * (0.36 + breathSwell * 0.15 + beatFlash * 0.045 + warmthBlend * 0.055),
      );
      const alphaBase = Math.min(
        0.85,
        0.22 + breathSwell * 0.14 + k * 0.14 + beatFlash * 0.08 + warmthBlend * 0.09,
      );

      // Outer soft amber-ember aura -> opalescent cyan-violet pearl aura
      const halo = ctx.createRadialGradient(glowX, glowY, p.size * 0.015, glowX, glowY, haloRadius);
      halo.addColorStop(0, mixRgba([255, 198, 108], [164, 214, 255], s, alphaBase));
      halo.addColorStop(0.28, mixRgba([238, 138, 56], [148, 118, 232], s, alphaBase * 0.58));
      halo.addColorStop(
        0.62,
        mixRgba(
          [182, 72, 24],
          [204, 152, 240],
          s,
          alphaBase * (p.bareFlame ? 0.2 : 0.28),
        ),
      );
      halo.addColorStop(1, p.bareFlame ? 'rgba(0, 0, 0, 0)' : 'rgba(120, 48, 18, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(glowX, glowY, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Inner tight hot bloom hugging the luminous upper-middle belly
      ctx.save();
      ctx.globalCompositeOperation = s > 0.5 ? 'source-over' : 'lighter';
      const innerBloomR = Math.max(
        2,
        flameH * (0.58 + breathSwell * 0.1 + forces.flicker * 0.12 + beatFlash * 0.06),
      );
      const innerBloomAlpha = Math.min(
        0.48,
        0.16 + breathSwell * 0.09 + forces.flicker * 0.08 + k * 0.09 + warmthBlend * 0.06 + beatFlash * 0.06,
      );
      const innerBloom = ctx.createRadialGradient(
        glowX + leanX * 0.12,
        glowY,
        1,
        glowX + leanX * 0.12,
        glowY,
        innerBloomR,
      );
      innerBloom.addColorStop(0, mixRgba([255, 220, 140], [186, 236, 255], s, innerBloomAlpha));
      innerBloom.addColorStop(0.45, mixRgba([245, 138, 48], [134, 88, 224], s, innerBloomAlpha * 0.45));
      innerBloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = innerBloom;
      ctx.beginPath();
      ctx.arc(glowX + leanX * 0.12, glowY, innerBloomR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (!p.bareFlame) {
        // 2. Strong expanding Heart-Rate Pulse Rings radiating from the flame core
        if (validBpm !== null) {
          const ringColor = '240, 145, 86';
          for (const offset of [0, 0.5]) {
            const ph = (beatPhase + offset) % 1;
            const r = p.size * (0.1 + ph * 0.36);
            const alpha = (1 - ph) * (offset === 0 ? 0.58 : 0.26);
            ctx.strokeStyle = `rgba(${ringColor}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = offset === 0 ? 2.4 : 1.4;
            ctx.beginPath();
            ctx.arc(cx, flameCenterY, r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // 3. Peripheral Left (Ida) / Right (Pingala) Nostril Flow Arcs
        const arcR = p.size * 0.42;
        const drawNostrilArc = (side: 'left' | 'right') => {
          const active = p.activeNostril === side || p.activeNostril === 'both';
          const isLeft = side === 'left';
          const color = isLeft ? '130, 186, 236' : '240, 146, 86';

          // Faint resting guide arc
          const startA = isLeft ? Math.PI * 0.68 : Math.PI * 0.32;
          const endA = isLeft ? Math.PI * 1.32 : -Math.PI * 0.32;
          ctx.strokeStyle = `rgba(${color}, ${active ? '0.18' : '0.07'})`;
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(cx, flameCenterY, arcR, startA, endA, !isLeft);
          ctx.stroke();

          if (!active) return;

          // Active sweep rising on inhale, descending on exhale
          const span = Math.PI * 0.64;
          const amt =
            p.plannedPhase === 'inhale'
              ? easedProg
              : p.plannedPhase === 'exhale'
                ? 1 - easedProg
                : 1;
          const swept = Math.max(0.05, span * amt);
          ctx.strokeStyle = `rgba(${color}, ${(0.45 + amt * 0.45).toFixed(3)})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          if (isLeft) {
            ctx.arc(cx, flameCenterY, arcR, startA, startA + swept, false);
          } else {
            ctx.arc(cx, flameCenterY, arcR, startA, startA - swept, true);
          }
          ctx.stroke();
        };
        drawNostrilArc('left');
        drawNostrilArc('right');

        // 4. Candle wax body & glowing melted wax pool
        const candleW = p.size * 0.145;
        const candleH = p.size * 0.2;
        const waxTopY = baseY + p.size * 0.03;

        const waxGrad = ctx.createLinearGradient(cx, waxTopY, cx, waxTopY + candleH);
        waxGrad.addColorStop(0, 'rgba(248, 224, 184, 0.92)');
        waxGrad.addColorStop(0.28, 'rgba(218, 178, 130, 0.72)');
        waxGrad.addColorStop(1, 'rgba(84, 62, 46, 0.08)');
        ctx.fillStyle = waxGrad;
        ctx.beginPath();
        ctx.roundRect(cx - candleW / 2, waxTopY, candleW, candleH, [8, 8, 2, 2]);
        ctx.fill();

        // Melted pool ellipse at candle rim
        const poolGrad = ctx.createRadialGradient(
          cx,
          waxTopY + 3,
          2,
          cx,
          waxTopY + 3,
          Math.max(4, candleW * 0.56),
        );
        poolGrad.addColorStop(0, 'rgba(255, 222, 152, 0.9)');
        poolGrad.addColorStop(0.65, 'rgba(220, 148, 72, 0.42)');
        poolGrad.addColorStop(1, 'rgba(180, 110, 56, 0.1)');
        ctx.fillStyle = poolGrad;
        ctx.beginPath();
        ctx.ellipse(cx, waxTopY + 3, candleW * 0.5, candleW * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Bare flame mode: only the active-side luminous nostril flow arc (inactive side stays pitch black)
        if (p.plannedPhase !== 'rest') {
          const arcR = p.size * 0.42;
          const drawBareNostrilArc = (side: 'left' | 'right') => {
            if (p.activeNostril !== side && p.activeNostril !== 'both') return;
            const isLeft = side === 'left';
            const arcRgb: readonly [number, number, number] = isLeft
              ? [Math.round(lerp(130, 56, s)), Math.round(lerp(186, 92, s)), Math.round(lerp(236, 178, s))]
              : [Math.round(lerp(240, 152, s)), Math.round(lerp(146, 58, s)), Math.round(lerp(86, 108, s))];
            const color = `${arcRgb[0]}, ${arcRgb[1]}, ${arcRgb[2]}`;
            const startA = isLeft ? Math.PI * 0.68 : Math.PI * 0.32;
            const span = Math.PI * 0.64;
            const amt =
              p.plannedPhase === 'inhale'
                ? easedProg
                : p.plannedPhase === 'exhale'
                  ? 1 - easedProg
                  : 1;
            const swept = Math.max(0.05, span * amt);
            const endA = isLeft ? startA + swept : startA - swept;

            ctx.lineCap = 'round';
            // Soft outer halo stroke
            ctx.strokeStyle = `rgba(${color}, ${(0.09 + amt * 0.08).toFixed(3)})`;
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.arc(cx, flameCenterY, arcR, startA, endA, !isLeft);
            ctx.stroke();

            // Delicate luminous inner arc
            ctx.strokeStyle = `rgba(${color}, ${(0.38 + amt * 0.34).toFixed(3)})`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(cx, flameCenterY, arcR, startA, endA, !isLeft);
            ctx.stroke();

            // Subtle luminous leading bead at the moving arc endpoint
            const beadX = cx + Math.cos(endA) * arcR;
            const beadY = flameCenterY + Math.sin(endA) * arcR;
            ctx.fillStyle = `rgba(${color}, ${(0.22 + amt * 0.2).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(beadX, beadY, 5.5, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(${color}, ${(0.75 + amt * 0.22).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(beadX, beadY, 2.4, 0, Math.PI * 2);
            ctx.fill();
          };
          drawBareNostrilArc('left');
          drawBareNostrilArc('right');
        }
      }

      // 5. True multi-layered candle flame anatomy driven by physical entropy
      const wickTipX = cx + forces.draftX * 1.6;
      const wickTipY = baseY - 8;

      // Layer A — Soft crimson-vermilion corona -> electric magenta-indigo Mackie rim
      const coronaH = flameH * 1.07;
      const coronaGrad = ctx.createRadialGradient(
        cx + leanX * 0.32,
        flameBaseY - coronaH * 0.44,
        Math.max(1, flameW * 0.14),
        cx + leanX * 0.42,
        flameBaseY - coronaH * 0.46,
        Math.max(2, coronaH * 0.66),
      );
      coronaGrad.addColorStop(0, mixRgba([255, 118, 32], [218, 76, 214], s, 0.52 + s * 0.16));
      coronaGrad.addColorStop(0.55, mixRgba([212, 54, 12], [72, 42, 168], s, 0.22 + s * 0.24));
      coronaGrad.addColorStop(1, mixRgba([150, 24, 6], [42, 18, 92], s, 0));
      ctx.fillStyle = coronaGrad;
      traceFlamePath(ctx, cx, flameBaseY + 1, flameW, flameH, leanX, tipX, ripple, 1.18, 1.07);
      ctx.fill();

      // Layer B — Golden-amber mantle -> inverted sapphire-cyan / liquid silver-violet
      const mantleGrad = ctx.createRadialGradient(
        cx + leanX * 0.38,
        baseY - 10 - flameH * 0.5,
        Math.max(1, flameW * 0.1),
        cx + leanX * 0.32,
        baseY - 10 - flameH * 0.44,
        Math.max(2, flameH * 0.68),
      );
      mantleGrad.addColorStop(0, mixRgba([255, 250, 224], [198, 228, 255], s, 0.98));
      mantleGrad.addColorStop(0.32, mixRgba([255, 204, 88], [76, 158, 248], s, 0.95));
      mantleGrad.addColorStop(0.68, mixRgba([242, 124, 34], [62, 68, 198], s, 0.84 + s * 0.08));
      mantleGrad.addColorStop(1, mixRgba([208, 66, 14], [168, 68, 196], s, 0.12 + s * 0.16));
      ctx.fillStyle = mantleGrad;
      traceFlamePath(ctx, cx, flameBaseY, flameW, flameH, leanX, tipX, ripple, 1, 1);
      ctx.fill();

      // Layer C — Sapphire-cyan oxygen cup -> inverted molten coral-gold rim
      ctx.save();
      traceFlamePath(ctx, cx, flameBaseY, flameW, flameH, leanX, tipX, ripple, 1.01, 1.0);
      ctx.clip();
      const cupGrad = ctx.createRadialGradient(
        cx + leanX * 0.08,
        baseY - 4 - flameH * 0.06,
        Math.max(1, flameW * 0.24),
        cx + leanX * 0.12,
        baseY - 4 - flameH * 0.11,
        Math.max(2, flameW * 1.18),
      );
      cupGrad.addColorStop(0, mixRgba([68, 148, 255], [255, 166, 78], s, 0.78));
      cupGrad.addColorStop(0.55, mixRgba([116, 198, 255], [244, 114, 128], s, 0.34 + s * 0.18));
      cupGrad.addColorStop(1, mixRgba([70, 120, 220], [220, 96, 62], s, 0));
      ctx.fillStyle = cupGrad;
      ctx.beginPath();
      ctx.moveTo(cx - flameW * 1.25, baseY - 2);
      ctx.quadraticCurveTo(cx - flameW * 1.15, baseY - 4 - flameH * 0.26, cx + leanX * 0.12, baseY - 4 - flameH * 0.26);
      ctx.quadraticCurveTo(cx + flameW * 1.15, baseY - 4 - flameH * 0.26, cx + flameW * 1.25, baseY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Layer D — Dark inner combustion hollow -> inverted pearlescent ivory hollow
      const hollowH = flameH * 0.26;
      const hollowW = flameW * 0.38;
      const hollowGrad = ctx.createRadialGradient(
        cx + leanX * 0.08,
        baseY - 6 - hollowH * 0.36,
        1,
        cx + leanX * 0.1,
        baseY - 6 - hollowH * 0.42,
        Math.max(2, hollowH * 0.74),
      );
      hollowGrad.addColorStop(0, mixRgba([16, 8, 9], [242, 238, 252], s, 0.76 + s * 0.14));
      hollowGrad.addColorStop(0.62, mixRgba([24, 12, 8], [220, 214, 240], s, 0.42));
      hollowGrad.addColorStop(1, mixRgba([24, 12, 8], [220, 214, 240], s, 0));
      ctx.fillStyle = hollowGrad;
      traceFlamePath(
        ctx,
        cx,
        baseY - 6,
        hollowW,
        hollowH,
        leanX * 0.25,
        cx + leanX * 0.2,
        ripple * 0.25,
        1,
        1,
      );
      ctx.fill();

      // Layer E — Charred curved wick -> pale silver-lavender wick + electric cyan-indigo tip
      const wickBaseY = p.bareFlame ? baseY + 6 : baseY + p.size * 0.03 + 3;
      const wickCtrlX = p.bareFlame ? cx - 1.5 : cx - 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = mixRgba([36, 22, 16], [198, 192, 224], s, 0.92);
      ctx.lineWidth = p.bareFlame ? 2.2 : 2.6;
      ctx.beginPath();
      ctx.moveTo(cx, wickBaseY);
      ctx.quadraticCurveTo(wickCtrlX, baseY - 1, wickTipX, wickTipY);
      ctx.stroke();

      // Subtle warm rim highlight along the top edge of the wick
      ctx.strokeStyle = mixRgba([255, 162, 78], [108, 224, 255], s, 0.22 + forces.flicker * 0.18);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx + 0.5, wickBaseY - 1);
      ctx.quadraticCurveTo(wickCtrlX + 0.7, baseY - 1.8, wickTipX + 0.3, wickTipY - 0.5);
      ctx.stroke();

      // Glowing ember -> electric cyan-indigo tip
      const emberAlpha = Math.min(0.98, 0.78 + forces.flicker * 0.22);
      ctx.fillStyle = mixRgba([255, 118, 38], [62, 198, 255], s, emberAlpha);
      ctx.beginPath();
      ctx.arc(wickTipX, wickTipY, 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = mixRgba([255, 234, 174], [24, 16, 68], s, 0.64 + forces.flicker * 0.28);
      ctx.beginPath();
      ctx.arc(wickTipX + 0.2, wickTipY - 0.3, 1.0, 0, Math.PI * 2);
      ctx.fill();

      // Layer F — Trataka focal core: incandescent ivory-white -> velvet obsidian-indigo negative core
      const coreBaseY = baseY - 8 - flameH * 0.2;
      const coreTopY = baseY - 8 - flameH * 0.8;
      const coreH = Math.max(4, coreBaseY - coreTopY);
      const coreW = flameW * 0.44;
      const coreLeanX = leanX * 0.72;
      const coreTipX = cx + coreLeanX + forces.tipCurl * p.size * 0.036 + ripple * p.size * 0.004;
      const coreAlpha = 0.78 + forces.shimmer * 0.18;

      const whiteCoreAlpha = coreAlpha * clamp01(1 - s / 0.65);
      if (whiteCoreAlpha > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const coreGrad = ctx.createRadialGradient(
          cx + coreLeanX * 0.55,
          coreBaseY - coreH * 0.48,
          1,
          cx + coreLeanX * 0.6,
          coreBaseY - coreH * 0.48,
          Math.max(2, coreH * 0.68),
        );
        coreGrad.addColorStop(0, `rgba(255, 255, 248, ${whiteCoreAlpha.toFixed(3)})`);
        coreGrad.addColorStop(0.5, `rgba(255, 236, 168, ${(whiteCoreAlpha * 0.65).toFixed(3)})`);
        coreGrad.addColorStop(1, 'rgba(255, 224, 128, 0)');
        ctx.fillStyle = coreGrad;
        traceFlamePath(
          ctx,
          cx + leanX * 0.18,
          coreBaseY,
          coreW,
          coreH,
          coreLeanX * 0.7,
          coreTipX,
          ripple * 0.6,
          1,
          1,
        );
        ctx.fill();
        ctx.restore();
      }

      const negCoreAlpha = coreAlpha * clamp01((s - 0.35) / 0.65);
      if (negCoreAlpha > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        const negGrad = ctx.createRadialGradient(
          cx + coreLeanX * 0.55,
          coreBaseY - coreH * 0.48,
          1,
          cx + coreLeanX * 0.6,
          coreBaseY - coreH * 0.48,
          Math.max(2, coreH * 0.68),
        );
        negGrad.addColorStop(0, `rgba(14, 10, 42, ${negCoreAlpha.toFixed(3)})`);
        negGrad.addColorStop(0.52, `rgba(34, 24, 88, ${(negCoreAlpha * 0.72).toFixed(3)})`);
        negGrad.addColorStop(1, 'rgba(58, 42, 138, 0)');
        ctx.fillStyle = negGrad;
        traceFlamePath(
          ctx,
          cx + leanX * 0.18,
          coreBaseY,
          coreW,
          coreH,
          coreLeanX * 0.7,
          coreTipX,
          ripple * 0.6,
          1,
          1,
        );
        ctx.fill();
        ctx.restore();
      }

      // Layer G — Rising tip heat-wisp -> ultraviolet-cyan shimmer wisp
      const wispEnergy = isStatic
        ? 0
        : clamp01((forces.flicker - 0.35) * 1.1 + p.breathDraft * 0.55 + Math.abs(forces.tipCurl) * 0.45);
      if (wispEnergy > 0.05) {
        const wispH = 6 + wispEnergy * 10;
        const wispCurl = forces.tipCurl * 10 + Math.sin(timeSec * 8.2) * 3 * wispEnergy;
        const wispTopY = tipY - wispH;
        const wispGrad = ctx.createLinearGradient(tipX, tipY + 2, tipX + wispCurl, wispTopY);
        wispGrad.addColorStop(0, mixRgba([255, 194, 92], [118, 224, 255], s, 0.34 * wispEnergy));
        wispGrad.addColorStop(0.55, mixRgba([240, 118, 36], [164, 92, 242], s, 0.18 * wispEnergy));
        wispGrad.addColorStop(1, mixRgba([220, 80, 20], [112, 62, 210], s, 0));

        ctx.save();
        ctx.globalCompositeOperation = s > 0.5 ? 'source-over' : 'lighter';
        ctx.strokeStyle = wispGrad;
        ctx.lineWidth = Math.max(1.2, flameW * 0.18 * wispEnergy);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tipX, tipY + 3);
        ctx.quadraticCurveTo(
          tipX + wispCurl * 0.35,
          tipY - wispH * 0.45,
          tipX + wispCurl,
          wispTopY,
        );
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [entropy]);

  return (
    <div className="cf-wrap" style={{ width: size, height: size }}>
      <canvas
        ref={canvasRef}
        className="cf-canvas"
        aria-label="Procedural candle flame responding to physical randomness, breath, and heart rate"
        role="img"
      />
    </div>
  );
}
