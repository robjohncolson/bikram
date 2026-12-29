import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { SensorsWorkbench } from './SensorsWorkbench';

describe('SensorsWorkbench', () => {
  it('renders cleanly during SSR when Web Bluetooth and mediaDevices are unavailable', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/sensors']}>
        <SensorsWorkbench />
      </MemoryRouter>,
    );

    expect(html).toContain('Sensors Workbench');
    expect(html).toContain('Heart Rate Monitor');
    expect(html).toContain('Connect Heart Rate');
    expect(html).toContain('Simultaneous Audio Check');
    expect(html).toContain('Acoustic Breath Probe');
    expect(html).toContain('Download diagnostic JSON');
    expect(html).toContain('href="/"');
    expect(html).toContain('Back to deck');
  });
});
