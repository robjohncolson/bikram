import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getCourseModule } from './course';
import { SomaticDebrief, debriefNotesStartOpen, debriefSession } from './SomaticDebrief';

const module = getCourseModule('m1-rooting');
if (!module) throw new Error('missing rooting module');

const metrics = { grounding: 4, palmWarmth: 3, breathEase: 5, stillnessDepth: 2 };

describe('debriefSession', () => {
  it('keeps v2 fields only when they are set', () => {
    const plain = debriefSession({
      id: 'qg-1',
      at: Date.UTC(2026, 7, 27, 16, 0, 0),
      module,
      context: 'baseline',
      intention: '  settle  ',
      durationSec: 600.2,
      metrics,
      recallAnchor: '   ',
      notes: '  quiet  ',
    });
    expect(plain.intention).toBe('settle');
    expect(plain.durationSec).toBe(600);
    expect(plain.somaticNotes).toBe('quiet');
    expect(plain.recallAnchor).toBeUndefined();
    expect(plain.styleMode).toBeUndefined();
    expect(plain.emotionalTone).toBeUndefined();

    const tagged = debriefSession({
      id: 'qg-2',
      at: Date.UTC(2026, 7, 27, 16, 0, 0),
      module,
      context: 'sacramental-onset',
      durationSec: 90,
      metrics,
      styleMode: 'familiar-flow',
      emotionalTone: 'clearing',
      recallAnchor: ' warm soles ',
    });
    expect(tagged).toMatchObject({
      moduleId: 'm1-rooting',
      styleMode: 'familiar-flow',
      emotionalTone: 'clearing',
      recallAnchor: 'warm soles',
    });
  });
});

describe('SomaticDebrief', () => {
  it('offers an emotional tone and the 26 & 2 handoff when a continuation is provided', () => {
    const html = renderToStaticMarkup(
      <SomaticDebrief
        module={module}
        context="sacramental-onset"
        durationSec={1200}
        styleMode="familiar-flow"
        onContinue={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(html).toContain('Processing / Heavy');
    expect(html).toContain('Clearing');
    expect(html).toContain('Open &amp; Steady');
    expect(html).toContain('Autonomous &amp; Clear');
    expect(html).toContain('Skip Debrief → Start 26 &amp; 2');
    expect(html).toContain('Save &amp; Continue into 26 &amp; 2');
    expect(html).toContain('Save session');
  });

  it('keeps the original check-in when no Bikram handoff is wired', () => {
    const html = renderToStaticMarkup(
      <SomaticDebrief module={module} context="baseline" durationSec={600} onClose={() => undefined} />,
    );
    expect(html).not.toContain('Skip Debrief');
    expect(html).not.toContain('Save &amp; Continue');
    expect(html).toContain('Skip check-in');
    expect(html).toContain('Save session');
    expect(html).toContain('id="qg-somatic-notes"');
    expect(html).not.toContain('+ Add a quick note');
  });
});

describe('debriefNotesStartOpen', () => {
  it('starts the journal closed only on a sacramental onset', () => {
    expect(debriefNotesStartOpen('sacramental-onset')).toBe(false);
    expect(debriefNotesStartOpen('baseline')).toBe(true);
  });

  it('makes the onset save zero-typing: no textarea, action first', () => {
    const html = renderToStaticMarkup(
      <SomaticDebrief
        module={module}
        context="sacramental-onset"
        durationSec={1200}
        styleMode="familiar-flow"
        onContinue={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(html).toContain('+ Add a quick note (optional)');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Save &amp; Continue into 26 &amp; 2');
    expect(html).toContain('value="3"');
    expect(html).not.toContain('id="qg-somatic-notes"');
    expect(html).toContain('Processing / Heavy');
  });
});
