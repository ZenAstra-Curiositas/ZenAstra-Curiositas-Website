import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as DataModule from '../../src/lib/data.ts';

type Data = typeof DataModule;

/**
 * Requirement: the establishment (31 December 2026) must never be shown as having happened before that date, and
 * "Established" is shown only when the date has been reached AND the owner has confirmed it in the site settings.
 * (Until 29 December 2026 the confirmation came from the review register, which is now kept privately.)
 */
async function institutionOn(today: string, confirmed = false) {
  process.env.ZAC_NOW = today;
  vi.resetModules(); // getInstitution() caches its first result
  vi.doMock('../../src/lib/content.ts', () => ({ getTeam: async () => [] }));
  const data = await vi.importActual<Data>('../../src/lib/data.ts');
  vi.doMock('../../src/lib/data.ts', () => ({
    ...data,
    site: { ...data.site, establishment: { ...data.site.establishment, confirmed } },
  }));
  return (await import('../../src/lib/institution.ts')).getInstitution();
}

const originalNow = process.env.ZAC_NOW;
afterEach(() => {
  process.env.ZAC_NOW = originalNow;
  vi.doUnmock('../../src/lib/content.ts');
  vi.doUnmock('../../src/lib/data.ts');
});

describe('establishment wording', () => {
  it('says "Planned establishment" before the date', async () => {
    const { establishment } = await institutionOn('2026-12-19');
    expect(establishment.label).toBe('Planned establishment: 31 December 2026');
    expect(establishment.established).toBe(false);
  });

  it('does not say "Established" on or after the date without the confirmation', async () => {
    for (const today of ['2026-12-31', '2027-03-01']) {
      const { establishment } = await institutionOn(today);
      expect(establishment.label).toBe('Founding date: 31 December 2026');
      expect(establishment.established).toBe(false);
    }
  });

  it('says "Established" once the date is reached and it is confirmed', async () => {
    const { establishment } = await institutionOn('2027-01-05', true);
    expect(establishment.label).toBe('Established 31 December 2026');
    expect(establishment.established).toBe(true);
  });

  it('cannot read as established before the date, even when marked confirmed', async () => {
    const { establishment } = await institutionOn('2026-06-01', true);
    expect(establishment.established).toBe(false);
    expect(establishment.label).toMatch(/^Planned establishment/);
  });

  it('is not marked confirmed in the committed settings before the date', async () => {
    const { site } = await vi.importActual<Data>('../../src/lib/data.ts');
    expect(site.establishment.confirmed).toBe(false);
  });
});

describe('identity', () => {
  it("shows the owner's official description and tagline, word for word", async () => {
    const { site } = await vi.importActual<Data>('../../src/lib/data.ts');
    expect(site.descriptor).toBe('An Independent Student-Led International Science Media and Education Initiative.');
    expect((await institutionOn('2026-12-29')).tagline).toBe(
      'A Place for Curiosity, Passions, and Dreams Without Boundaries.',
    );
  });
});
