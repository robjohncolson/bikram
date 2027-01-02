import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const sensorState = {
  breathMeterEnabled: false,
  micActive: true,
};

vi.mock('../sensors', () => ({
  useSensors: () => ({
    breathMeterEnabled: sensorState.breathMeterEnabled,
    micActive: sensorState.micActive,
    subscribeBreathFrames: () => () => {},
  }),
}));

import { BreathMeter } from './BreathMeter';

describe('breath meter', () => {
  it('stays unmounted while Show Breath Meter is off', () => {
    sensorState.breathMeterEnabled = false;
    const html = renderToStaticMarkup(<BreathMeter />);
    expect(html).toBe('');
  });

  it('mounts the diagnostic readout only after the meter is enabled', () => {
    sensorState.breathMeterEnabled = true;
    const html = renderToStaticMarkup(<BreathMeter />);
    expect(html).toContain('Breath meter');
    expect(html).toContain('Silent');
  });
});
