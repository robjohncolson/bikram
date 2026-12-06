import { Children } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import App from './App';
import { QigongHome } from './qigong/QigongHome';

const pacerKeys = vi.hoisted(() => [] as (string | null)[]);
const routePaths = vi.hoisted(() => [] as string[]);
const homeElements = vi.hoisted(() => [] as unknown[]);

vi.mock('react-router-dom', async (original) => ({
  ...await original<typeof import('react-router-dom')>(),
  Routes: ({ children }: { children: ReactNode }) => {
    const routes = Children.toArray(children) as ReactElement<{ path: string; element: ReactElement }>[];
    routePaths.push(...routes.map((route) => route.props.path));
    pacerKeys.push(routes.find((route) => route.props.path === '/bikram')!.props.element.key);
    homeElements.push(routes.find((route) => route.props.path === '/')?.props.element.type);
    return null;
  },
}));

it('mounts Qigong home at / and keeps the Pacer and player routes', () => {
  routePaths.length = 0;
  homeElements.length = 0;
  renderToStaticMarkup(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
  expect(routePaths).toEqual(expect.arrayContaining([
    '/',
    '/qigong/practice/:moduleId',
    '/qigong/dawn',
    '/qigong/preview',
    '/bikram',
    '/pace',
  ]));
  expect(homeElements.at(-1)).toBe(QigongHome);
});

it('preserves the Pacer element identity across query-only /bikram changes', () => {
  pacerKeys.length = 0;
  for (const query of ['?program=short', '', '?from=4', '?figure=sprite']) {
    renderToStaticMarkup(<MemoryRouter initialEntries={[`/bikram${query}`]}><App /></MemoryRouter>);
  }
  expect(new Set(pacerKeys).size).toBe(1);
});
