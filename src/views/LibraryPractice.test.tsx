import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryPractice } from './LibraryPractice';
import { Library } from './Library';
import { libraryAsanas } from '../data/library';
import { navigationSection } from '../navigation';

afterEach(() => vi.unstubAllGlobals());
it('makes every library entry discoverable and directly practicable', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const html = renderToStaticMarkup(<MemoryRouter><Library /></MemoryRouter>);
  for (const a of libraryAsanas) expect(html).toContain(`/practice/library?pose=${a.id}`);
  const builder = renderToStaticMarkup(<MemoryRouter><LibraryPractice /></MemoryRouter>);
  expect(builder.match(/aria-label="Add /g)).toHaveLength(56);
  expect(builder).toContain('Prepare practice');
  expect(navigationSection('/practice/library')).toBe('practice');
});
it('selects a linked posture with its source timing and cautions', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/practice/library?pose=utthita-trikonasana']}><LibraryPractice /></MemoryRouter>);
  expect(html).toContain('Hold for item 1');
  expect(html).toContain('30s / 30s');
  expect(html).toContain('Before practicing');
  expect(html).not.toContain('Add a posture from the library below to begin.');
});
