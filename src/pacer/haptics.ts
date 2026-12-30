import type { NadiNostril, NadiPhase } from './nadiShodhana';

export const NADI_CLOSING_HAPTIC: number[] = [40, 90, 40, 90, 70];

export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function nadiHapticPattern(phase: NadiPhase, nostril: NadiNostril): number[] {
  if (phase === 'inhale') {
    return nostril === 'right' ? [28, 70, 28] : [28];
  }
  if (phase === 'hold') {
    return [18];
  }
  return [55];
}

export function vibratePattern(pattern: number | number[]): void {
  if (!hapticsSupported()) return;
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  try {
    navigator.vibrate(pattern);
  } catch {
    // Haptics are strictly optional.
  }
}

export interface MediaSessionOptions {
  title: string;
  artist: string;
  playing: boolean;
  onPlay: () => void;
  onPause: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
}

export function syncMediaSession(opts: MediaSessionOptions): () => void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
    return () => {};
  }
  const ms = navigator.mediaSession;
  try {
    if (typeof MediaMetadata === 'function') {
      ms.metadata = new MediaMetadata({
        title: opts.title,
        artist: opts.artist,
      });
    }
    ms.playbackState = opts.playing ? 'playing' : 'paused';
    ms.setActionHandler('play', opts.onPlay);
    ms.setActionHandler('pause', opts.onPause);
    ms.setActionHandler('nexttrack', opts.onNext ?? null);
    ms.setActionHandler('previoustrack', opts.onPrevious ?? null);
  } catch {
    return () => {};
  }

  return () => {
    try {
      ms.playbackState = 'none';
      ms.setActionHandler('play', null);
      ms.setActionHandler('pause', null);
      ms.setActionHandler('nexttrack', null);
      ms.setActionHandler('previoustrack', null);
    } catch {
      // Ignore browsers that reject clearing handlers.
    }
  };
}
