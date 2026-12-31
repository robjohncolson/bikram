import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Zone2 } from './Zone2';

describe('Zone2 idle screen', () => {
  it('shows the separate prescriptive track with red weekly boxes', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Zone2 />
      </MemoryRouter>,
    );
    expect(html).toContain('Suggested Prescriptive Practice');
    expect(html).toContain('Zone 2 aerobic');
    expect(html).toContain('not done');
    expect(html).toContain('0/4 completed this week');
    expect(html).toContain('Begin Zone 2');
    expect(html).toContain('Indoor / No GPS');
    expect(html).toContain('Powerbeats Pro 2');
    expect(html).toContain('Card 0 · Breath');
    expect(html).toContain('26 &amp; 2 deck');
    expect(html).not.toContain('Nadi Shodhana');
  });
});
