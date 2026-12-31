import { useEffect, useRef } from 'react';

export interface Zone2StarfieldProps {
  starsEarned: number;
  locked: boolean;
  dropout: boolean;
  beatPhase: number;
  compact?: boolean;
}

function token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function Zone2Starfield({
  starsEarned,
  locked,
  dropout,
  beatPhase,
  compact = false,
}: Zone2StarfieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || (compact ? 120 : 180);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = token('--zone-pocket', '#000000');
    ctx.fillRect(0, 0, width, height);

    const star = token('--zone-star', '#f0d7a2');
    const dim = token('--zone-star-dim', '#8a7350');
    const count = Math.max(0, Math.min(48, starsEarned));
    const pulse = 0.72 + 0.28 * Math.sin(beatPhase * Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const x = ((i * 73) % 97) / 97 * width;
      const y = ((i * 41) % 89) / 89 * height;
      const drift = locked && !dropout ? 0 : ((i % 5) - 2) * 1.4;
      const radius = (locked && !dropout ? 2.4 : 1.6) * pulse;
      ctx.beginPath();
      ctx.fillStyle = locked && !dropout ? star : dim;
      ctx.globalAlpha = locked && !dropout ? 0.95 : 0.45;
      ctx.arc(x + drift, y + drift * 0.4, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, [beatPhase, compact, dropout, locked, starsEarned]);

  return (
    <canvas
      ref={canvasRef}
      className={compact ? 'z2-starfield z2-starfield-compact' : 'z2-starfield'}
      aria-hidden="true"
    />
  );
}
