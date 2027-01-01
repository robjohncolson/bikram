import { Children } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import App from './App';
import { Practice } from './views/Practice';

const practiceKeys = vi.hoisted(() => [] as (string | null)[]);
const routePaths = vi.hoisted(() => [] as string[]);
const homeElements = vi.hoisted(() => [] as unknown[]);
const practiceElements = vi.hoisted(() => [] as unknown[]);

vi.mock('react-router-dom', async (original) => ({
  ...await original<typeof import('react-router-dom')>(),
  Routes: ({ children }: { children: ReactNode }) => {
    const routes = Children.toArray(children) as ReactElement<{ path: string; element: ReactElement }>[];
    routePaths.push(...routes.map((route) => route.props.path));
    const rootRoute = routes.find((route) => route.props.path === '/')!;
    const practiceRoute = routes.find((route) => route.props.path === '/practice');
    homeElements.push(rootRoute.props.element.type);
    if (practiceRoute) {
      practiceKeys.push(practiceRoute.props.element.key);
      practiceElements.push(practiceRoute.props.element.type);
    }
    return null;
  },
}));

it('renders unified Option A header (Settings + Log), mounts Nadi at /, Practice at /practice, and keeps Sequence out of top nav', () => {
  routePaths.length = 0;
  homeElements.length = 0;
  practiceElements.length = 0;
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
  expect(routePaths).toEqual(
    expect.arrayContaining(['*', '/', '/practice', '/sequence', '/pose/:id', '/nadi-shodhana', '/bikram', '/pace', '/sensors']),
  );
  expect(routePaths).not.toContain('/library');
  expect(routePaths).not.toContain('/today');
  expect(routePaths).not.toContain('/train');
  expect(practiceElements.at(-1)).toBe(Practice);
  expect(html).toContain('26 &amp; 2');
  expect(html).toContain('Settings');
  expect(html).toContain('Log');
  expect(html).not.toContain('Reconnect Powerbeats');
  expect(html).not.toContain('Swap in/out');
  expect(html).not.toContain('>Sequence<');
});

it('preserves Practice element identity across query-only /practice changes', () => {
  practiceKeys.length = 0;
  for (const query of ['?program=short', '', '?from=4', '?figure=sprite']) {
    renderToStaticMarkup(<MemoryRouter initialEntries={[`/practice${query}`]}><App /></MemoryRouter>);
  }
  expect(new Set(practiceKeys).size).toBe(1);
});
