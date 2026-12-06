import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { QIGONG_FORMS } from './forms';
import { QigongHome } from './QigongHome';
import { QigongPreview } from './QigongPreview';

function render(props: { initialFormId?: string } = {}): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(QigongPreview, props)),
  );
}

describe('QigongPreview', () => {
  it('renders the form selector, phase control and motion badge', () => {
    const html = render();
    expect(html).toContain('aria-label="Form"');
    for (const form of QIGONG_FORMS) {
      expect(html).toContain(form.name);
    }
    expect(html).toContain('aria-label="Phase"');
    expect(html).toContain('data-motion-curve');
  });

  it('hides the rep-side controls on a form that is not bilateral', () => {
    const html = render({ initialFormId: 'wuji-stance' });
    expect(html).not.toContain('Rep 2 (R - Mirrored)');
    expect(html).toContain('data-bilateral="false"');
  });

  it('shows both rep sides on a bilateral form', () => {
    const html = render({ initialFormId: 'knocking-door-of-life' });
    expect(html).toContain('Rep 1 (L)');
    expect(html).toContain('Rep 2 (R - Mirrored)');
    expect(html).toContain('data-bilateral="true"');
  });

  it('reports the bounce curve of the shaking form', () => {
    const html = render({ initialFormId: 'shaking-nine-gates' });
    expect(html).toContain('data-motion-curve="bounce"');
  });

  it('reports the heel-drop curve of the toe bounce', () => {
    const html = render({ initialFormId: 'bouncing-on-toes' });
    expect(html).toContain('data-motion-curve="heel-drop"');
  });

  it('lists every keyframe label of the overhead form', () => {
    const html = render({ initialFormId: 'hold-up-heavens' });
    for (const label of ['Hands low', 'Rising', 'Reaching up', 'Arms wide']) {
      expect(html).toContain(label);
    }
  });

  it('does not load the three.js figure during static rendering', () => {
    expect(render()).not.toContain('<canvas');
  });

  it('links the course page to the inspector', () => {
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(QigongHome, { sessions: [], now: 0 }),
      ),
    );
    expect(html).toContain('href="/qigong/preview"');
    expect(html).toContain('Pose Inspector');
  });
});
