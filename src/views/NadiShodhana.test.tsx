import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import {
  NADI_DEFAULT_TARGET_ROUNDS,
  NADI_SOFT_CAP_ROUNDS,
  buildNadiSteps,
  buildPranayamaSteps,
  completedNadiRoundsAt,
  completionsNeededToGrow,
  createNadiProgressionState,
  nadiSnapshotAt,
  pranayamaSnapshotAt,
  recordNadiOutcome,
} from '../pacer';
import { NadiShodhana } from './NadiShodhana';

describe('nadiSnapshotAt', () => {
  it('walks 4-phase alternate nostril cycle without hold and rolls rounds cleanly', () => {
    const cfg = { countSec: 6, holdSec: 0 };
    expect(nadiSnapshotAt(0, cfg)).toMatchObject({ round: 1, phase: 'inhale', nostril: 'left' });
    expect(nadiSnapshotAt(6, cfg)).toMatchObject({ round: 1, phase: 'exhale', nostril: 'right' });
    expect(nadiSnapshotAt(12, cfg)).toMatchObject({ round: 1, phase: 'inhale', nostril: 'right' });
    expect(nadiSnapshotAt(18, cfg)).toMatchObject({ round: 1, phase: 'exhale', nostril: 'left' });
    expect(nadiSnapshotAt(24, cfg)).toMatchObject({ round: 2, phase: 'inhale', nostril: 'left' });
  });

  it('inserts top retention holds into a 6-phase cycle when holdSec > 0', () => {
    const cfg = { countSec: 4, holdSec: 2 };
    expect(nadiSnapshotAt(0, cfg)).toMatchObject({ round: 1, stepCount: 6, phase: 'inhale', nostril: 'left' });
    expect(nadiSnapshotAt(4, cfg)).toMatchObject({ round: 1, phase: 'hold', nostril: 'both' });
    expect(nadiSnapshotAt(6, cfg)).toMatchObject({ round: 1, phase: 'exhale', nostril: 'right' });
    expect(nadiSnapshotAt(10, cfg)).toMatchObject({ round: 1, phase: 'inhale', nostril: 'right' });
    expect(nadiSnapshotAt(14, cfg)).toMatchObject({ round: 1, phase: 'hold', nostril: 'both' });
    expect(nadiSnapshotAt(16, cfg)).toMatchObject({ round: 1, phase: 'exhale', nostril: 'left' });
    expect(nadiSnapshotAt(20, cfg)).toMatchObject({ round: 2, phase: 'inhale', nostril: 'left' });
  });
});

describe('nadiProgression', () => {
  it('defaults to 8 rounds and grows fast below 8, then consolidates 2–3 completions from 8 to 12', () => {
    const start = createNadiProgressionState();
    expect(start).toEqual({ targetRounds: NADI_DEFAULT_TARGET_ROUNDS, completionsAtTarget: 0 });
    expect(completionsNeededToGrow(5)).toBe(1);
    expect(completionsNeededToGrow(7)).toBe(1);
    expect(completionsNeededToGrow(8)).toBe(2);
    expect(completionsNeededToGrow(9)).toBe(2);
    expect(completionsNeededToGrow(10)).toBe(3);
    expect(completionsNeededToGrow(11)).toBe(3);

    // 0 completed rounds never penalizes
    expect(recordNadiOutcome(start, 0, 8)).toMatchObject({
      next: { targetRounds: 8, completionsAtTarget: 0 },
      completedTarget: false,
      steppedUp: false,
      steppedDown: false,
    });

    // Early checkout 4/8 -> 5, 1/8 -> 2 (minimum)
    const early4 = recordNadiOutcome(start, 4, 8);
    expect(early4).toMatchObject({
      next: { targetRounds: 5, completionsAtTarget: 0 },
      completedTarget: false,
      steppedDown: true,
    });
    expect(recordNadiOutcome(start, 1, 8).next.targetRounds).toBe(2);

    // Fast rebuild below 8: +1 per completed session
    const r6 = recordNadiOutcome(early4.next, 5, 5);
    expect(r6).toMatchObject({ next: { targetRounds: 6, completionsAtTarget: 0 }, steppedUp: true });
    const r7 = recordNadiOutcome(r6.next, 6, 6);
    expect(r7.next.targetRounds).toBe(7);
    const r8 = recordNadiOutcome(r7.next, 7, 7);
    expect(r8.next.targetRounds).toBe(8);

    // Slow deepening: 8 -> 9 (2), 9 -> 10 (2), 10 -> 11 (3), 11 -> 12 (3), capped at 12
    let st = r8.next;
    st = recordNadiOutcome(st, 8, 8).next;
    expect(st).toEqual({ targetRounds: 8, completionsAtTarget: 1 });
    st = recordNadiOutcome(st, 8, 8).next;
    expect(st).toEqual({ targetRounds: 9, completionsAtTarget: 0 });
    st = recordNadiOutcome(st, 9, 9).next;
    expect(st).toEqual({ targetRounds: 9, completionsAtTarget: 1 });
    st = recordNadiOutcome(st, 9, 9).next;
    expect(st).toEqual({ targetRounds: 10, completionsAtTarget: 0 });
    st = recordNadiOutcome(st, 10, 10).next;
    st = recordNadiOutcome(st, 10, 10).next;
    expect(st).toEqual({ targetRounds: 10, completionsAtTarget: 2 });
    st = recordNadiOutcome(st, 10, 10).next;
    expect(st).toEqual({ targetRounds: 11, completionsAtTarget: 0 });
    st = recordNadiOutcome(st, 11, 11).next;
    st = recordNadiOutcome(st, 11, 11).next;
    st = recordNadiOutcome(st, 11, 11).next;
    expect(st).toEqual({ targetRounds: NADI_SOFT_CAP_ROUNDS, completionsAtTarget: 0 });

    const capped = recordNadiOutcome(st, 12, 12);
    expect(capped).toMatchObject({
      next: { targetRounds: NADI_SOFT_CAP_ROUNDS, completionsAtTarget: 0 },
      completedTarget: true,
      steppedUp: false,
    });
  });

  it('counts a round as completed anywhere inside its closing Exhale Left step', () => {
    expect(completedNadiRoundsAt({ round: 4, stepIndex: 1, stepCount: 4, stepProgress: 0.9 })).toBe(3);
    expect(completedNadiRoundsAt({ round: 4, stepIndex: 3, stepCount: 4, stepProgress: 0.1 })).toBe(4);
    expect(completedNadiRoundsAt({ round: 4, stepIndex: 3, stepCount: 4, stepProgress: 0.5 })).toBe(4);
    expect(completedNadiRoundsAt({ round: 1, stepIndex: 3, stepCount: 4, stepProgress: 0.1 })).toBe(1);
    expect(recordNadiOutcome(createNadiProgressionState(8), 1, 8).next.targetRounds).toBe(2);
  });

  it('builds 6-phase Kumbhaka cycles for 6s and 8s retention holds', () => {
    const h6 = buildNadiSteps({ countSec: 6, holdSec: 6 });
    expect(h6).toHaveLength(6);
    expect(h6.filter((s) => s.phase === 'hold').map((s) => s.durationSec)).toEqual([6, 6]);

    const h8 = buildNadiSteps({ countSec: 6, holdSec: 8 });
    expect(h8).toHaveLength(6);
    expect(h8.filter((s) => s.phase === 'hold').map((s) => s.durationSec)).toEqual([8, 8]);
  });
});

describe('NadiShodhana view', () => {
  it('renders cleanly during SSR with hyperbolic tree, 8 rounds, calm deck dock, and controls', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <NadiShodhana />
      </MemoryRouter>,
    );
    expect(html).toContain('Nadi Shodhana');
    expect(html).toContain('8 rounds');
    expect(html).not.toContain('Mic off');
    expect(html).toContain('ht-canvas');
    expect(html).not.toContain('cf-canvas');
    expect(html).toContain('ns-phase-label');
    expect(html).not.toContain('ns-pips');
    expect(html).toContain('Rest your gaze on the center vertex');
    expect(html).toContain('ns-stage-lower');
    expect(html).toContain('breath-sparkles--fullscreen');
    expect(html).not.toContain('ns-hr-halo');
    expect(html).not.toContain('ns-sync-note');
    expect(html).not.toContain('Breath heard');
    expect(html).toContain('Begin');
    expect(html).toContain('Settings');
    expect(html).toContain('6:6:6');
    expect(html).toContain('26 &amp; 2 deck');
    expect(html).not.toContain('Reconnect Powerbeats');
    expect(html).not.toContain('Swap in/out');
    expect(html).not.toContain('>Cards<');
    expect(html).not.toContain('Jump to pose');
    expect(html).not.toContain('Auto-Rotate');
    expect(html).not.toContain('>Swap<');
    expect(html).toContain('Nadi');
    expect(html).toContain('Ujjayi');
    expect(html).not.toContain('Box');
    expect(html).not.toContain('4–7–8');
    expect(html).not.toContain('Zone 2');
  });
});

describe('Pranayama family step builders', () => {
  it('builds hands-free Box (4:4:4:4), 4–7–8, and Ujjayi cycles with nostril="both"', () => {
    const box4 = buildPranayamaSteps('box', { countSec: 4, holdSec: 4 });
    expect(box4.map((s) => [s.phase, s.nostril, s.durationSec])).toEqual([
      ['inhale', 'both', 4],
      ['hold', 'both', 4],
      ['exhale', 'both', 4],
      ['hold', 'both', 4],
    ]);
    const box6 = buildPranayamaSteps('box', { countSec: 6, holdSec: 0 });
    expect(box6.map((s) => s.durationSec)).toEqual([6, 6, 6, 6]);
    expect(pranayamaSnapshotAt('box', 16, { countSec: 4, holdSec: 4 })).toMatchObject({
      round: 2,
      phase: 'inhale',
      nostril: 'both',
    });

    const r478 = buildPranayamaSteps('478', { countSec: 4, holdSec: 7 });
    expect(r478.map((s) => [s.phase, s.nostril, s.durationSec])).toEqual([
      ['inhale', 'both', 4],
      ['hold', 'both', 7],
      ['exhale', 'both', 8],
    ]);
    expect(pranayamaSnapshotAt('478', 19, { countSec: 4, holdSec: 7 })).toMatchObject({
      round: 2,
      phase: 'inhale',
      nostril: 'both',
    });

    const uj0 = buildPranayamaSteps('ujjayi', { countSec: 6, holdSec: 0 });
    expect(uj0.map((s) => [s.phase, s.nostril, s.durationSec])).toEqual([
      ['inhale', 'both', 6],
      ['exhale', 'both', 6],
    ]);
    const uj2 = buildPranayamaSteps('ujjayi', { countSec: 6, holdSec: 2 });
    expect(uj2.map((s) => [s.phase, s.nostril, s.durationSec])).toEqual([
      ['inhale', 'both', 6],
      ['hold', 'both', 2],
      ['exhale', 'both', 6],
    ]);
  });
});
