import { describe, expect, it } from 'vitest';
import { navigationSection, practiceQuery, shouldBlockClassNavigation } from './navigation';

describe('Bikram 26 & 2 navigation', () => {
  it('groups breath and practice routes cleanly', () => {
    expect(navigationSection('/')).toBe('breath');
    expect(navigationSection('/nadi-shodhana')).toBe('breath');
    expect(navigationSection('/practice')).toBe('practice');
    expect(navigationSection('/bikram')).toBe('practice');
    expect(navigationSection('/pace')).toBe('practice');
    expect(navigationSection('/sequence')).toBe('practice');
    expect(navigationSection('/pose/camel')).toBe('practice');
    expect(navigationSection('/zone2')).toBeUndefined();
    expect(navigationSection('/missing')).toBeUndefined();
  });

  it('extracts class selection parameters without figure flags', () => {
    expect(practiceQuery('?program=short&figure=rig')).toBe('program=short');
    expect(practiceQuery('?from=4&figure=sprite')).toBe('from=4');
    expect(practiceQuery('?card=3&figure=rig')).toBe('card=3');
    expect(practiceQuery('?ladder=3&sets=1')).toBe('ladder=3&sets=1');
    expect(practiceQuery('')).toBe('');
  });

  it('blocks navigation only when leaving an active session for another path', () => {
    expect(shouldBlockClassNavigation(true, '/', '/sequence')).toBe(true);
    expect(shouldBlockClassNavigation(true, '/', '/')).toBe(false);
    expect(shouldBlockClassNavigation(false, '/', '/sequence')).toBe(false);
  });
});
