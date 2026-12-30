import { describe, expect, it, vi } from 'vitest';

// content.ts talks to Astro's content layer at call time only; the gate itself is a pure function.
vi.mock('astro:content', () => ({ getCollection: vi.fn(), getEntry: vi.fn() }));

const { isPublicProfile } = await import('../../src/lib/content.ts');

type Gate = Parameters<typeof isPublicProfile>[0];
const profile = (published: boolean, consentConfirmed: boolean, nameVerified: boolean, positionVerified: boolean) =>
  ({ published, consentConfirmed, nameVerified, positionVerified }) as Gate;

describe('isPublicProfile: the team privacy gate', () => {
  it('is public ONLY when published, consented, name-verified and position-verified', () => {
    for (let mask = 0; mask < 16; mask++) {
      const [a, b, c, d] = [0, 1, 2, 3].map((bit) => Boolean(mask & (1 << bit)));
      expect(isPublicProfile(profile(a, b, c, d)), `mask ${mask.toString(2).padStart(4, '0')}`).toBe(mask === 15);
    }
  });
});
