import { classifyWidth, BREAKPOINTS } from './breakpoints';

describe('classifyWidth (port M3 de Flutter)', () => {
  it('compact < 600', () => {
    expect(classifyWidth(0)).toBe('compact');
    expect(classifyWidth(599)).toBe('compact');
  });

  it('medium 600–839', () => {
    expect(classifyWidth(600)).toBe('medium');
    expect(classifyWidth(839)).toBe('medium');
  });

  it('expanded 840–1199', () => {
    expect(classifyWidth(840)).toBe('expanded');
    expect(classifyWidth(1199)).toBe('expanded');
  });

  it('large 1200–1599', () => {
    expect(classifyWidth(1200)).toBe('large');
    expect(classifyWidth(1599)).toBe('large');
  });

  it('extraLarge 1600+', () => {
    expect(classifyWidth(1600)).toBe('extraLarge');
    expect(classifyWidth(4000)).toBe('extraLarge');
  });

  it('límites coinciden con ResponsiveBreakpoints de Flutter', () => {
    expect(BREAKPOINTS.compact).toBe(600);
    expect(BREAKPOINTS.medium).toBe(840);
    expect(BREAKPOINTS.large).toBe(1200);
    expect(BREAKPOINTS.extraLarge).toBe(1600);
  });
});
