/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SIDECHAIN_DUB_DEPTH,
  SIDECHAIN_LUB_DEPTH,
  SIDECHAIN_RECOVERY_MAX_SEC,
  SIDECHAIN_RECOVERY_MIN_SEC,
  SIDECHAIN_REST_GAIN,
  SIDECHAIN_STAGE1_DEPTH,
  planSidechainDuck,
  sidechainDepth,
  sidechainGainAt,
  sidechainRecoverySec,
  sidechainReleaseGain,
} from './sidechainPump';

describe('Ujjayi sidechain pump', () => {
  it('ducks stage 2+ lub and dub into the house ranges and keeps stage 1 gentler', () => {
    expect(sidechainDepth(1, 'kick')).toBeGreaterThanOrEqual(0.62);
    expect(sidechainDepth(1, 'kick')).toBeLessThanOrEqual(0.68);
    expect(SIDECHAIN_STAGE1_DEPTH).toBeGreaterThan(SIDECHAIN_LUB_DEPTH);

    for (const stage of [2, 3, 4] as const) {
      const lub = sidechainDepth(stage, 'kick');
      const dub = sidechainDepth(stage, 'dub');
      expect(lub).toBeGreaterThanOrEqual(0.22);
      expect(lub).toBeLessThanOrEqual(0.3);
      expect(dub).toBeGreaterThanOrEqual(0.38);
      expect(dub).toBeLessThanOrEqual(0.48);
      expect(lub).toBeLessThan(dub);
    }
    expect(SIDECHAIN_DUB_DEPTH).toBeGreaterThan(SIDECHAIN_LUB_DEPTH);
  });

  it('scales recovery with heartbeat tempo inside musical bounds', () => {
    const seated = sidechainRecoverySec(75);
    const walking = sidechainRecoverySec(118);
    expect(walking).toBeLessThan(seated);
    expect(seated).toBeGreaterThanOrEqual(SIDECHAIN_RECOVERY_MIN_SEC);
    expect(seated).toBeLessThanOrEqual(SIDECHAIN_RECOVERY_MAX_SEC);
    expect(walking).toBeGreaterThanOrEqual(SIDECHAIN_RECOVERY_MIN_SEC);
    expect(walking).toBeLessThanOrEqual(SIDECHAIN_RECOVERY_MAX_SEC);
    expect(sidechainRecoverySec(48)).toBe(SIDECHAIN_RECOVERY_MAX_SEC);
    expect(sidechainRecoverySec(168)).toBe(SIDECHAIN_RECOVERY_MIN_SEC);
  });

  it('attacks to the planned depth and swells back to unity', () => {
    const event = planSidechainDuck(1, 2, 'kick', 75, [], true);
    expect(event).not.toBeNull();
    const ducked = sidechainGainAt(1 + event!.attackSec, [event!], true);
    expect(ducked).toBeGreaterThanOrEqual(0.22);
    expect(ducked).toBeLessThanOrEqual(0.3);
    const mid = sidechainGainAt(1 + event!.attackSec + event!.recoverySec * 0.5, [event!], true);
    expect(mid).toBeGreaterThan(ducked);
    expect(mid).toBeLessThan(1);
    expect(sidechainGainAt(1 + event!.attackSec + event!.recoverySec, [event!], true)).toBeCloseTo(1, 5);
    expect(sidechainReleaseGain(event!.depth, 1)).toBe(1);
  });

  it('bypasses the pump at unity when Drum Beat is muted', () => {
    const event = planSidechainDuck(0.5, 3, 'kick', 118, [], true)!;
    expect(planSidechainDuck(0.5, 3, 'kick', 118, [], false)).toBeNull();
    expect(sidechainGainAt(0.5 + event.attackSec, [event], false)).toBe(SIDECHAIN_REST_GAIN);
    expect(sidechainGainAt(0.52, [event], false)).toBe(1);
  });

  it('keeps Breath Tones off the ducked pad, bass, and chop-tail path', () => {
    const source = readFileSync(new URL('./ujjayiEngine.ts', import.meta.url), 'utf8');
    expect(source).toContain('padBus.connect(sidechainDuckGain)');
    expect(source).toContain('bassBus.connect(sidechainDuckGain)');
    expect(source).toContain('delayL.connect(sidechainDuckGain)');
    expect(source).toContain('delayR.connect(sidechainDuckGain)');
    expect(source).toContain('breathBus.connect(eqLow)');
    expect(source).not.toContain('breathBus.connect(sidechainDuckGain)');
    expect(source).toContain('triggerSidechain(when, \'kick\')');
    expect(source).toContain('releaseSidechain(ctx.currentTime)');
  });
});
