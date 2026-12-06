import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { SaturdayArcCard } from './SaturdayArcCard';
import { DEFAULT_LOCATION } from './storage';
import { formatLocalTime, getSunriseTime } from './sunrise';

const NOW = new Date(2026, 7, 27, 12, 0, 0).getTime();

function renderCard(props: Partial<Parameters<typeof SaturdayArcCard>[0]> = {}) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SaturdayArcCard now={NOW} location={DEFAULT_LOCATION} {...props} />
    </MemoryRouter>,
  );
}

function inputTag(html: string, id: string): string {
  return html.match(new RegExp(`<input[^>]*data-prep="${id}"[^>]*>`))?.[0] ?? '';
}

describe('SaturdayArcCard', () => {
  it('opens the arc, keeps the prep list collapsed, and names today sunrise', () => {
    const html = renderCard();
    expect(html).toContain('<details class="qg-arc-details" open="">');
    expect(html).toContain('<details class="qg-prep">');
    expect(html).not.toContain('<details class="qg-prep" open');
    const sunrise = formatLocalTime(
      getSunriseTime(new Date(NOW), DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lon),
    );
    expect(html).toContain(sunrise);
    expect(html).toContain('3 AM prep checklist');
    expect(html).toContain('Reset checklist');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Start 3 AM Flow');
    expect(html).toContain(
      'href="/qigong/practice/m0-onset-warmup?autostart=1&amp;style=familiar-flow&amp;mode=familiar-flow&amp;audio=chimes-only&amp;context=sacramental-onset"',
    );
    expect(html).toContain('href="/qigong/practice/m0-onset-warmup?style=familiar-flow"');
  });

  it('checks only the known prep ids it is given', () => {
    const html = renderCard({ prepChecked: ['water', 'bogus', 'water'] });
    expect(inputTag(html, 'water')).toContain('checked');
    expect(inputTag(html, 'oj')).not.toContain('checked');
    expect(inputTag(html, 'buffer')).not.toContain('checked');
    expect(inputTag(html, 'layers')).not.toContain('checked');
    expect(html).toContain('Buffer aspirin and TTFD (B1) with light food');
  });
});
