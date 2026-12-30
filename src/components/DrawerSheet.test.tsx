import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DrawerSheet } from './DrawerSheet';

describe('DrawerSheet', () => {
  it('renders nothing when closed and renders a dialog with Close button when open', () => {
    expect(
      renderToStaticMarkup(
        <DrawerSheet open={false} title="Hidden" onClose={() => {}}>
          <p>Secret</p>
        </DrawerSheet>,
      ),
    ).toBe('');

    const html = renderToStaticMarkup(
      <DrawerSheet open title="Settings" subtitle="Esc to close" tone="stage" onClose={() => {}}>
        <p>Controls</p>
      </DrawerSheet>,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('data-tone="stage"');
    expect(html).toContain('Controls');
  });
});
