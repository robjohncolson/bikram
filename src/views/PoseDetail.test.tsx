import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PoseDetail } from './PoseDetail';

function renderPose(id = 'half-moon') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/pose/${id}`]}>
      <Routes><Route path="/pose/:id" element={<PoseDetail />} /></Routes>
    </MemoryRouter>,
  );
}

describe('PoseDetail study view', () => {
  it('links directly to Practice starting from this posture', () => {
    const html = renderPose('half-moon');
    expect(html).toContain('href="/?from=2"');
    expect(html).toContain('Practice from here');
  });

  it('includes setup, alignment, muscle body map, and cautions without chakras or classical drawer', () => {
    const html = renderPose('half-moon');
    expect(html).toContain('How to');
    expect(html).toContain('Proprioceptive alignment');
    expect(html).toContain('Your body');
    expect(html).toContain('Cautions');
    expect(html).not.toContain('Chakras');
    expect(html).not.toContain('Go deeper');
    expect(html).not.toContain('/train?drill=');
  });
});
