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
  bareFlame?: boolean;
  paused?: boolean;
  size?: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeInOut(t: number): number {
  const x = clamp01(t);
  return (1 - Math.cos(Math.PI * x)) / 2;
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
    let beatPhase = 0;
    let syncBlend = 0; // -1 counter (cool blue) .. 0 neutral .. +1 aligned (warm ember)
    let breathSwell = 0.5;
    let warmthBlend = 0;

    const render = (now: number) => {
      const dt = Math.max(0.004, Math.min(0.08, (now - lastTime) / 1000));
      lastTime = now;

      const p = propsRef.current;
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

      // Smoothly blend breath-sync hue state
      const targetSync = p.breathSync === 'aligned' ? 1 : p.breathSync === 'counter' ? -1 : 0;
      syncBlend += (targetSync - syncBlend) * Math.min(1, dt * 4.5);
      const targetWarmth = p.paused ? 0 : clamp01(p.warmth ?? 0);
      warmthBlend += (targetWarmth - warmthBlend) * Math.min(1, dt * 1.6);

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
      if (validBpm !== null && !p.paused && !prefersReduced) {
        beatPhase = (beatPhase + (dt * validBpm) / 60) % 1;
        // Double-peaked organic lub-dub brightness envelope
        const lub = Math.exp(-Math.pow((beatPhase - 0.08) / 0.09, 2));
        const dub = 0.55 * Math.exp(-Math.pow((beatPhase - 0.28) / 0.1, 2));
        beatFlash = Math.min(1, lub + dub);
      }

      // Entropy forces (frozen gently if reduced motion or paused)
      const forces =
        prefersReduced || p.paused
          ? { draftX: 0, flicker: 0.5, tipCurl: 0, shimmer: 0.5, activeSources: [] }
          : entropy.step(dt, p.breathDraft);

      // 1. Atmospheric halo — naturally warm amber, pulsing subtly with breath & heart rate
      const haloRadius = p.size * (0.34 + breathSwell * 0.16 + beatFlash * 0.045 + warmthBlend * 0.055);
      const halo = ctx.createRadialGradient(
        cx,
        flameCenterY,
        p.size * 0.02,
        cx,
        flameCenterY,
        haloRadius,
      );
      const k = Math.max(0, syncBlend);
      const alphaBase = Math.min(0.85, 0.24 + breathSwell * 0.16 + k * 0.14 + beatFlash * 0.08 + warmthBlend * 0.09);
      halo.addColorStop(0, `rgba(255, 198, 108, ${alphaBase.toFixed(3)})`);
      halo.addColorStop(0.42, `rgba(226, 118, 52, ${(alphaBase * (p.bareFlame ? 0.42 : 0.52)).toFixed(3)})`);
      halo.addColorStop(1, p.bareFlame ? 'rgba(0, 0, 0, 0)' : 'rgba(120, 48, 18, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, flameCenterY, haloRadius, 0, Math.PI * 2);
      ctx.fill();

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
        const poolGrad = ctx.createRadialGradient(cx, waxTopY + 3, 2, cx, waxTopY + 3, candleW * 0.56);
        poolGrad.addColorStop(0, 'rgba(255, 222, 152, 0.9)');
        poolGrad.addColorStop(0.65, 'rgba(220, 148, 72, 0.42)');
        poolGrad.addColorStop(1, 'rgba(180, 110, 56, 0.1)');
        ctx.fillStyle = poolGrad;
        ctx.beginPath();
        ctx.ellipse(cx, waxTopY + 3, candleW * 0.5, candleW * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();

        // Dark wick + tiny ember tip
        ctx.strokeStyle = 'rgba(42, 26, 18, 0.95)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx, waxTopY + 3);
        ctx.quadraticCurveTo(cx - 2, baseY - 1, cx + forces.draftX * 1.6, baseY - 8);
        ctx.stroke();
      } else {
        // Bare flame mode: only the active-side luminous nostril flow arc (inactive side stays pitch black)
        if (p.plannedPhase !== 'rest') {
          const arcR = p.size * 0.42;
          const drawBareNostrilArc = (side: 'left' | 'right') => {
            if (p.activeNostril !== side && p.activeNostril !== 'both') return;
            const isLeft = side === 'left';
            const color = isLeft ? '130, 186, 236' : '240, 146, 86';
            const startA = isLeft ? Math.PI * 0.68 : Math.PI * 0.32;
            const span = Math.PI * 0.64;
            const amt =
              p.plannedPhase === 'inhale'
                ? easedProg
                : p.plannedPhase === 'exhale'
                  ? 1 - easedProg
                  : 1;
            const swept = Math.max(0.05, span * amt);

            ctx.lineCap = 'round';
            // Soft outer halo stroke
            ctx.strokeStyle = `rgba(${color}, ${(0.09 + amt * 0.08).toFixed(3)})`;
            ctx.lineWidth = 6;
            ctx.beginPath();
            if (isLeft) ctx.arc(cx, flameCenterY, arcR, startA, startA + swept, false);
            else ctx.arc(cx, flameCenterY, arcR, startA, startA - swept, true);
            ctx.stroke();

            // Delicate luminous inner arc
            ctx.strokeStyle = `rgba(${color}, ${(0.38 + amt * 0.34).toFixed(3)})`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            if (isLeft) ctx.arc(cx, flameCenterY, arcR, startA, startA + swept, false);
            else ctx.arc(cx, flameCenterY, arcR, startA, startA - swept, true);
            ctx.stroke();
          };
          drawBareNostrilArc('left');
          drawBareNostrilArc('right');
        }

        // Tiny dark-faded wick directly beneath the flame
        ctx.strokeStyle = 'rgba(42, 26, 18, 0.85)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx, baseY + 6);
        ctx.quadraticCurveTo(cx - 1.5, baseY - 1, cx + forces.draftX * 1.6, baseY - 8);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(255, 168, 82, 0.92)';
      ctx.beginPath();
      ctx.arc(cx + forces.draftX * 1.6, baseY - 8, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // 5. Procedural multi-layered flame shaped by true hardware entropy
      const flameH = p.size * (0.27 + breathSwell * 0.095 + forces.flicker * 0.075 + beatFlash * 0.025);
      const flameW = p.size * (0.068 + forces.flicker * 0.018);
      const leanX = forces.draftX * p.size * 0.095;
      const tipX = cx + leanX * 1.15 + forces.tipCurl * p.size * 0.095;
      const tipY = baseY - 10 - flameH;
      const waistX = cx + leanX * 0.35 - forces.tipCurl * p.size * 0.022;

      // Outer luminous amber mantle
      const outerGrad = ctx.createRadialGradient(
        cx + leanX * 0.25,
        baseY - 14 - flameH * 0.28,
        flameW * 0.12,
        cx + leanX * 0.4,
        baseY - 12 - flameH * 0.45,
        flameH * 0.72,
      );
      outerGrad.addColorStop(0, 'rgba(255, 246, 216, 0.98)');
      outerGrad.addColorStop(0.3, 'rgba(255, 198, 92, 0.94)');
      outerGrad.addColorStop(0.66, 'rgba(232, 108, 38, 0.78)');
      outerGrad.addColorStop(1, 'rgba(190, 56, 16, 0)');
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - 4);
      ctx.bezierCurveTo(
        cx - flameW * 1.15,
        baseY - flameH * 0.18,
        waistX - flameW * 0.9,
        baseY - flameH * 0.66,
        tipX,
        tipY,
      );
      ctx.bezierCurveTo(
        waistX + flameW * 0.9,
        baseY - flameH * 0.66,
        cx + flameW * 1.15,
        baseY - flameH * 0.18,
        cx,
        baseY - 4,
      );
      ctx.fill();

      // Oxygen-rich blue flame base
      const blueGrad = ctx.createRadialGradient(cx, baseY - 9, 1, cx, baseY - 12, flameW * 0.95);
      blueGrad.addColorStop(0, 'rgba(110, 175, 255, 0.85)');
      blueGrad.addColorStop(1, 'rgba(70, 120, 220, 0)');
      ctx.fillStyle = blueGrad;
      ctx.beginPath();
      ctx.ellipse(cx + leanX * 0.1, baseY - 11, flameW * 0.62, flameH * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Incandescent Trataka inner core (focal point)
      const coreH = flameH * 0.56;
      const coreW = flameW * 0.48;
      const coreWaistX = cx + leanX * 0.25 - forces.tipCurl * p.size * 0.012;
      const coreAlpha = 0.88 + forces.shimmer * 0.12;
      const coreGrad = ctx.createRadialGradient(
        cx + leanX * 0.18,
        baseY - 14 - coreH * 0.28,
        1,
        cx + leanX * 0.25,
        baseY - 14 - coreH * 0.35,
        coreH * 0.72,
      );
      coreGrad.addColorStop(0, `rgba(255, 255, 245, ${coreAlpha.toFixed(3)})`);
      coreGrad.addColorStop(0.55, 'rgba(255, 232, 160, 0.85)');
      coreGrad.addColorStop(1, 'rgba(255, 190, 90, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.moveTo(cx, baseY - 10);
      ctx.bezierCurveTo(
        cx - coreW,
        baseY - 10 - coreH * 0.24,
        coreWaistX - coreW * 0.7,
        baseY - 10 - coreH * 0.72,
        cx + leanX * 0.75 + forces.tipCurl * p.size * 0.032,
        baseY - 10 - coreH,
      );
      ctx.bezierCurveTo(
        coreWaistX + coreW * 0.7,
        baseY - 10 - coreH * 0.72,
        cx + coreW,
        baseY - 10 - coreH * 0.24,
        cx,
        baseY - 10,
      );
      ctx.fill();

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
