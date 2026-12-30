import { describe, expect, it } from 'vitest';
import { PALETTE, ratio } from '../../scripts/contrast.mjs';

describe('WCAG contrast maths', () => {
  it('matches the reference values', () => {
    expect(ratio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(ratio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
  });
  it('composites a translucent foreground over its background', () => {
    expect(ratio('rgba(0,0,0,0.5)', '#FFFFFF')).toBeCloseTo(3.95, 1);
  });
  it('documents which palette pairs are safe for text', () => {
    expect(ratio(PALETTE['Oxford Blue'], PALETTE.White)).toBeGreaterThan(15);
    expect(ratio(PALETTE.White, PALETTE['Oxford Blue'])).toBeGreaterThan(15);
    expect(ratio(PALETTE['Deep Emerald'], PALETTE.White)).toBeGreaterThan(7);
    // Never set emerald text on Oxford Blue (or the reverse): contrast is far below AA.
    expect(ratio(PALETTE['Deep Emerald'], PALETTE['Oxford Blue'])).toBeLessThan(3);
  });
});
