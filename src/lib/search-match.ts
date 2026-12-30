/**
 * Matching and ranking for the site search. It runs entirely in the visitor's browser over the public index
 * (src/pages/search-index.json.ts): nothing typed is sent anywhere. Kept free of DOM code so it can be tested.
 */
export interface SearchEntry {
  title: string;
  url: string;
  type: string;
  summary: string;
  /** Plain text of the page, used for matching and for a short excerpt. */
  text: string;
}

export const MIN_QUERY = 2;

/** Lower case, without accents and with straight quotes, so that typing need not match typography. */
export const fold = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .toLowerCase();

export const terms = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** 0 when any term is missing; higher when terms appear in the title, then in the summary, then in the text. */
export function score(entry: SearchEntry, words: string[]): number {
  const title = fold(entry.title);
  const head = fold(`${entry.summary} ${entry.type}`);
  const body = fold(entry.text);
  let total = 0;
  for (const word of words) {
    if (title.includes(word)) total += title.startsWith(word) ? 12 : 8;
    else if (head.includes(word)) total += 3;
    else if (body.includes(word)) total += 1;
    else return 0;
  }
  return total;
}

/** Matching entries, best first (ties keep the index order). Too short a query matches nothing. */
export function search(index: SearchEntry[], query: string): SearchEntry[] {
  const words = terms(query);
  if (query.trim().length < MIN_QUERY || !words.length) return [];
  return index
    .map((entry, order) => ({ entry, order, value: score(entry, words) }))
    .filter((hit) => hit.value > 0)
    .sort((a, b) => b.value - a.value || a.order - b.order)
    .map((hit) => hit.entry);
}

/**
 * What to show under a result: the summary, or, when the words are only found further down the page,
 * a short excerpt around the first of them so the reader can see why it matched.
 */
export function excerpt(entry: SearchEntry, words: string[], width = 150): string {
  const head = fold(`${entry.title} ${entry.summary}`);
  if (words.every((word) => head.includes(word))) return entry.summary;
  const hay = entry.text.toLowerCase().replace(/[\u2018\u2019]/g, "'"); // same length as the original text
  const at = words.map((word) => hay.indexOf(word)).find((i) => i >= 0);
  if (at === undefined) return entry.summary;
  let start = Math.max(0, at - Math.round(width / 3));
  if (start > 0) start = entry.text.indexOf(' ', start) + 1 || start;
  let end = Math.min(entry.text.length, start + width);
  if (end < entry.text.length) end = entry.text.lastIndexOf(' ', end) > at ? entry.text.lastIndexOf(' ', end) : end;
  return `${start > 0 ? '… ' : ''}${entry.text.slice(start, end)}${end < entry.text.length ? ' …' : ''}`;
}
