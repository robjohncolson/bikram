import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { parseDraftNumber } from '../zone2';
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

describe('parseDraftNumber (Zone 2 numeric inputs)', () => {
  it('preserves partial multi-digit keystrokes without wiping them to null', () => {
    expect(parseDraftNumber('1', 40, 220, { allowEmpty: true })).toEqual({ valid: false, value: null });
    expect(parseDraftNumber('12', 40, 220, { allowEmpty: true })).toEqual({ valid: false, value: null });
    expect(parseDraftNumber('4', 10, 100, { allowEmpty: true })).toEqual({ valid: false, value: null });
    expect(parseDraftNumber('6', 30, 120, { allowEmpty: true })).toEqual({ valid: false, value: null });
  });

  it('commits valid in-range numbers immediately and handles empty/blur clamping cleanly', () => {
    expect(parseDraftNumber('125', 40, 220, { allowEmpty: true })).toEqual({ valid: true, value: 125 });
    expect(parseDraftNumber('42', 10, 100, { allowEmpty: true })).toEqual({ valid: true, value: 42 });
    expect(parseDraftNumber('60', 30, 120, { allowEmpty: true })).toEqual({ valid: true, value: 60 });
    expect(parseDraftNumber('180', 100, 230, { allowEmpty: true })).toEqual({ valid: true, value: 180 });
    expect(parseDraftNumber('', 40, 220, { allowEmpty: true })).toEqual({ valid: true, value: null });
    expect(parseDraftNumber('', 2, 6, { allowEmpty: false })).toEqual({ valid: false, value: null });
    expect(parseDraftNumber('35', 40, 220, { allowEmpty: true, clamp: true })).toEqual({ valid: true, value: 40 });
    expect(parseDraftNumber('250', 40, 220, { allowEmpty: true, clamp: true })).toEqual({ valid: true, value: 220 });
  });
});
