import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BreathCalibration } from './BreathCalibration';

describe('BreathCalibration', () => {
  it('renders Learn my breath trigger cleanly when uncalibrated', () => {
    const html = renderToStaticMarkup(<BreathCalibration />);
    expect(html).toContain('Learn my breath (~15s)');
  });
});
