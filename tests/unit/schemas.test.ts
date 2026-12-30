import { describe, expect, it } from 'vitest';
import { contactSchema, href, registerSchema, teamSchema, videoSchema } from '../../src/lib/schemas.ts';

describe('href: links are https, in-site paths, anchors or mailto only', () => {
  it.each(['https://example.org/a?b=1', '/about/', '/', 'mailto:hello@example.org', '#top'])('accepts %s', (v) => {
    expect(href.safeParse(v).success).toBe(true);
  });
  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'http://example.org',
    '//evil.example/x',
    'data:text/html,x',
    'ftp://example.org/x',
    'https://exa mple.org',
    '',
  ])('rejects %s', (v) => {
    expect(href.safeParse(v).success).toBe(false);
  });
});

describe('teamSchema: privacy by default', () => {
  it('leaves every new profile unpublished with all consent and verification flags off', () => {
    const parsed = teamSchema.parse({ name: 'Example Person', group: 'general', position: 'Member' });
    expect(parsed).toMatchObject({
      published: false,
      consentConfirmed: false,
      nameVerified: false,
      positionVerified: false,
    });
    expect(parsed.offices).toEqual([]);
  });
});

describe('images are held by this site, so opening a page contacts no other host', () => {
  const base = { title: 'Example video', videoUrl: 'https://youtu.be/dQw4w9WgXcQ', category: 'x', date: '2026-01-01' };
  it.each(['', '/uploads/still.png', '/src/assets/uploads/still.png'])('accepts "%s"', (thumbnail) => {
    expect(videoSchema.safeParse({ ...base, thumbnail }).success).toBe(true);
  });
  it.each([
    'https://i.ytimg.com/vi/x/hqdefault.jpg',
    '//cdn.example.com/a.png',
    '/\\cdn.example.com/a.png',
    '/\t/cdn.example.com/a.png',
    'data:image/png;base64,AAAA',
  ])('rejects %j', (thumbnail) => {
    expect(videoSchema.safeParse({ ...base, thumbnail }).success).toBe(false);
    expect(videoSchema.safeParse({ ...base, thumbnailUrl: thumbnail }).success).toBe(false);
  });
});

describe('contactSchema.formEndpoint: only a real Formspree endpoint, or empty', () => {
  const base = { intro: 'x', enquiries: [] };
  it.each(['', 'https://formspree.io/f/abc123XYZ'])('accepts "%s"', (formEndpoint) => {
    expect(contactSchema.safeParse({ ...base, formEndpoint }).success).toBe(true);
  });
  it.each([
    'http://formspree.io/f/abc123',
    'https://evil.example/f/abc123',
    'https://formspree.io/f/abc/../x',
    'https://formspree.io/f/',
  ])('rejects "%s"', (formEndpoint) => {
    expect(contactSchema.safeParse({ ...base, formEndpoint }).success).toBe(false);
  });
});

describe('dates and image paths', () => {
  const issue = (extra: Record<string, unknown>) =>
    registerSchema.safeParse({ issueId: 'ZAC-RR-001', title: 'A title', category: 'c', description: 'd', ...extra });

  it.each(['2026-12-31', '2028-02-29', '2026-12-31T10:00:00Z', '2026-12-31 10:00+06:00', new Date('2026-12-31')])(
    'accepts %s',
    (raised) => expect(issue({ raised }).success).toBe(true),
  );

  it.each([
    ['nothing', null],
    ['an empty string', ''],
    ['true', true],
    ['a number', 0],
    ['30 February', '2026-02-30'],
    ['29 February outside a leap year', '2027-02-29'],
    ['a month 13', '2026-13-01'],
    ['a time without its zone', '2026-12-31T10:00'],
    ['another order', '31-12-2026'],
    ['words', 'next Tuesday'],
    ['an invalid Date', new Date('x')],
  ])('refuses %s as a required date', (_what, raised) => expect(issue({ raised }).success).toBe(false));

  it('keeps the day that was written', () => {
    const parsed = issue({ raised: '2026-12-31' });
    expect(parsed.success && parsed.data.raised.toISOString()).toBe('2026-12-31T00:00:00.000Z');
  });

  it('lets an optional date be left out or left empty, but not be wrong', () => {
    for (const resolutionDate of [undefined, null, '']) {
      const parsed = issue({ raised: '2026-12-01', resolutionDate });
      expect(parsed.success && parsed.data.resolutionDate).toBeUndefined();
    }
    expect(issue({ raised: '2026-12-01' }).success).toBe(true);
    expect(issue({ raised: '2026-12-01', resolutionDate: '2026-02-30' }).success).toBe(false);
    expect(issue({ raised: '2026-12-01', resolutionDate: true }).success).toBe(false);
  });

  it.each(['/uploads/../private.png', '/uploads/%2e%2e/a.png', '/..', '//host/a.png', '/a\\b.png'])(
    'refuses %s as an image path',
    (photo) => expect(teamSchema.shape.photo.safeParse(photo).success).toBe(false),
  );

  it.each(['', '/uploads/a.png', '/uploads/a..b.png', '/uploads/.hidden/a.png'])(
    'accepts %j as an image path',
    (photo) => expect(teamSchema.shape.photo.safeParse(photo).success).toBe(true),
  );
});
