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

vi.mock('react-router-dom', async (original) => ({
  ...await original<typeof import('react-router-dom')>(),
  Routes: ({ children }: { children: ReactNode }) => {
    const routes = Children.toArray(children) as ReactElement<{ path: string; element: ReactElement }>[];
    routePaths.push(...routes.map((route) => route.props.path));
    const rootRoute = routes.find((route) => route.props.path === '/')!;
    practiceKeys.push(rootRoute.props.element.key);
    homeElements.push(rootRoute.props.element.type);
    return null;
  },
}));

it('mounts Practice at / and keeps only sequence, pose, and legacy redirects', () => {
  routePaths.length = 0;
  homeElements.length = 0;
  renderToStaticMarkup(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
  expect(routePaths).toEqual(expect.arrayContaining(['*', '/', '/sequence', '/pose/:id', '/bikram', '/pace']));
  expect(routePaths).not.toContain('/library');
  expect(routePaths).not.toContain('/today');
  expect(routePaths).not.toContain('/train');
  expect(homeElements.at(-1)).toBe(Practice);
});

it('preserves Practice element identity across query-only / changes', () => {
  practiceKeys.length = 0;
  for (const query of ['?program=short', '', '?from=4', '?figure=sprite']) {
    renderToStaticMarkup(<MemoryRouter initialEntries={[`/${query}`]}><App /></MemoryRouter>);
  }
  expect(new Set(practiceKeys).size).toBe(1);
});
