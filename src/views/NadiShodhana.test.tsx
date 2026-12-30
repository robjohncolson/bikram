import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { nadiSnapshotAt } from '../pacer';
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

describe('NadiShodhana view', () => {
  it('renders cleanly during SSR with procedural candle flame and controls', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/nadi-shodhana']}>
        <NadiShodhana />
      </MemoryRouter>,
    );
    expect(html).toContain('Nadi Shodhana');
    expect(html).toContain('cf-canvas');
    expect(html).toContain('ns-stage-lower');
    expect(html).toContain('breath-sparkles--fullscreen');
    expect(html).not.toContain('ns-hr-halo');
    expect(html).not.toContain('ns-sync-note');
    expect(html).not.toContain('Breath heard');
    expect(html).toContain('Begin');
    expect(html).toContain('Settings &amp; sensors');
  });
});
