export function navigationSection(path: string): 'practice' | 'sequence' | 'breath' | undefined {
  if (path === '/' || path === '/bikram' || path === '/pace') return 'practice';
  if (path === '/sequence' || path.startsWith('/pose/')) return 'sequence';
  if (path === '/nadi-shodhana') return 'breath';
  return undefined;
}

/** Query parameters that select a card, ladder, class, or starting posture on `/`. */
export function practiceQuery(search: string): string {
  const query = new URLSearchParams(search);
  const selection = new URLSearchParams();
  for (const key of ['program', 'from', 'card', 'ladder', 'sets']) {
    const value = query.get(key);
    if (value !== null) selection.set(key, value);
  }
  return selection.toString();
}

export function shouldBlockClassNavigation(active: boolean, currentPath: string, nextPath: string): boolean {
  return active && currentPath !== nextPath;
}
