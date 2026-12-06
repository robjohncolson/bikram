import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DAWN_CYCLE_SEC,
  DAWN_EXHALE_CUE,
  DAWN_INHALE_CUE,
  DawnGrounding,
  buildDawnLog,
  dawnBreathAt,
  dawnHaloScale,
} from './DawnGrounding';

describe('dawn breath clock', () => {
  it('inhales for 5.5s and exhales for 6.5s, then repeats', () => {
    expect(dawnBreathAt(0)).toEqual({ phase: 'inhale', progress: 0, cue: DAWN_INHALE_CUE });
    expect(dawnBreathAt(5.5).phase).toBe('exhale');
    expect(dawnBreathAt(5.5).progress).toBeCloseTo(0, 6);
    expect(dawnBreathAt(5.5).cue).toBe(DAWN_EXHALE_CUE);
    expect(dawnBreathAt(DAWN_CYCLE_SEC)).toEqual(dawnBreathAt(0));
    expect(dawnBreathAt(-4).phase).toBe('inhale');
    expect(dawnBreathAt(Number.NaN).phase).toBe('inhale');
  });

  it('widens the halo through the inhale and settles it through the exhale', () => {
    const start = dawnHaloScale(dawnBreathAt(0));
    const full = dawnHaloScale({ phase: 'inhale', progress: 1, cue: DAWN_INHALE_CUE });
    const empty = dawnHaloScale({ phase: 'exhale', progress: 1, cue: DAWN_EXHALE_CUE });
    expect(full).toBeGreaterThan(start);
    expect(empty).toBeCloseTo(start, 6);
  });
});

describe('dawn session log', () => {
  it('records a dawn-grounding session and keeps the tone optional', () => {
    const bare = buildDawnLog({ at: Date.UTC(2026, 11, 21, 12, 10), durationSec: 480.4 });
    expect(bare.moduleId).toBe('dawn-grounding');
    expect(bare.sessionKind).toBe('dawn-grounding');
    expect(bare.context).toBe('integration');
    expect(bare.durationSec).toBe(480);
    expect(bare.emotionalTone).toBeUndefined();

    const tagged = buildDawnLog({
      at: Date.UTC(2026, 11, 21, 12, 10),
      durationSec: 300,
      emotionalTone: 'autonomous-clear',
      id: 'dawn-fixed',
    });
    expect(tagged.id).toBe('dawn-fixed');
    expect(tagged.emotionalTone).toBe('autonomous-clear');
  });
});

describe('DawnGrounding view', () => {
  it('offers 5, 8 and 10 minutes, defaulting to 8, and the dual lens', () => {
    const html = renderToStaticMarkup(<DawnGrounding />);
    expect(html).toContain('Dawn Solar Grounding');
    expect(html).toContain('5 min');
    expect(html).toContain('8 min');
    expect(html).toContain('10 min');
    expect(html).toContain('aria-pressed="true">8 min');
    expect(html).toContain('cytochrome c oxidase');
    expect(html).toContain('Citrinitas');
    expect(html).toContain('Read before stepping outside');
    expect(html).toContain('Begin grounding');
    expect(html).toContain('Inhale 5.5s');
  });

  it('shows the breath cue while practicing and the tone row when complete', () => {
    const practicing = renderToStaticMarkup(<DawnGrounding initialPhase="practicing" />);
    expect(practicing).toContain(DAWN_INHALE_CUE);
    expect(practicing).toContain('End session');
    expect(practicing).toContain('8:00');

    const tone = renderToStaticMarkup(<DawnGrounding initialPhase="tone" />);
    expect(tone).toContain('Processing / Heavy');
    expect(tone).toContain('Open &amp; Steady');
    expect(tone).toContain('Autonomous &amp; Clear');
    expect(tone).toContain('Return without a tone');
  });
});
