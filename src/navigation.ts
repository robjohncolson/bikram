export function navigationSection(path: string): 'breath' | 'practice' | 'zone2' | undefined {
  if (path === '/' || path === '/nadi-shodhana') return 'breath';
  if (path === '/zone2') return 'zone2';
  if (
    path === '/practice' ||
    path === '/bikram' ||
    path === '/pace' ||
    path === '/sequence' ||
    path.startsWith('/pose/')
  ) {
    return 'practice';
  }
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
