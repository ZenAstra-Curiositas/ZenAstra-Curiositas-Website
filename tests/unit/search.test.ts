import { describe, expect, it } from 'vitest';
import { excerpt, fold, search, terms, type SearchEntry } from '../../src/lib/search-match.ts';

const make = (title: string, summary = '', text = '', type = 'Page'): SearchEntry => ({
  title,
  url: `/${title.toLowerCase()}/`,
  type,
  summary,
  text,
});
const index = [
  make('Governance', 'How ZAC is organised.', 'The President leads the organisation.'),
  make('Membership', 'Joining.', 'Members are expected to take part. Governance is shared.'),
  make('Contact', 'Write to us.', 'Enquiries about publishing are welcome.'),
];

describe('site search matching', () => {
  it('ignores case, accents and curly quotes', () => {
    expect(fold('Café ZAC’s “Idea”')).toBe('cafe zac\'s "idea"');
  });
  it('returns nothing for an empty or one-letter query', () => {
    expect(search(index, '')).toEqual([]);
    expect(search(index, '   ')).toEqual([]);
    expect(search(index, 'a')).toEqual([]);
  });
  it('requires every word and ranks title matches first', () => {
    expect(search(index, 'governance').map((e) => e.title)).toEqual(['Governance', 'Membership']);
    expect(search(index, 'governance members').map((e) => e.title)).toEqual(['Membership']);
    expect(search(index, 'zebra')).toEqual([]);
  });
  it('treats characters with a special meaning as plain text', () => {
    expect(search(index, '<img onerror=x>')).toEqual([]);
    expect(search(index, '.*(')).toEqual([]);
  });
  it('shows the summary, or an excerpt when the words are only further down', () => {
    expect(excerpt(index[0]!, terms('governance'))).toBe('How ZAC is organised.');
    expect(excerpt(index[2]!, terms('publishing'))).toContain('publishing');
    const long = make('Long', 'Short summary.', `${'word '.repeat(60)}needle ${'more '.repeat(60)}`);
    const shown = excerpt(long, terms('needle'));
    expect(shown).toContain('needle');
    expect(shown.startsWith('… ')).toBe(true);
    expect(shown.length).toBeLessThan(175);
  });
});
