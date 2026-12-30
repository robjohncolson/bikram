import { describe, expect, it } from 'vitest';
import {
  NADI_CLOSING_HAPTIC,
  hapticsSupported,
  nadiHapticPattern,
  syncMediaSession,
  vibratePattern,
} from './haptics';

describe('haptics and media session helpers', () => {
  it('returns distinct vibration patterns for left inhale, right inhale, hold, and exhale', () => {
    const leftIn = nadiHapticPattern('inhale', 'left');
    const rightIn = nadiHapticPattern('inhale', 'right');
    const hold = nadiHapticPattern('hold', 'both');
    const exhale = nadiHapticPattern('exhale', 'right');

    expect(leftIn).not.toEqual(rightIn);
    expect(hold).not.toEqual(leftIn);
    expect(exhale).not.toEqual(hold);
    expect(NADI_CLOSING_HAPTIC.length).toBeGreaterThan(2);
  });

  it('degrades safely when vibrate or mediaSession are absent', () => {
    expect(hapticsSupported()).toBe(false);
    expect(() => vibratePattern([30])).not.toThrow();
    const cleanup = syncMediaSession({
      title: 'Nadi Shodhana',
      artist: 'Inhale · Left nostril',
      playing: true,
      onPlay: () => {},
      onPause: () => {},
    });
    expect(() => cleanup()).not.toThrow();
  });
});
