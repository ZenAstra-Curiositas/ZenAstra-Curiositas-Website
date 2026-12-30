// Pure presentation logic for the initiatives pages (kept free of Astro imports so it can be unit-tested).

export interface HasStatus {
  data: { status: string };
}

export type GroupId = 'in-progress' | 'proposed' | 'delivered' | 'archived';

export interface InitiativeGroup<T> {
  id: GroupId;
  title: string;
  intro: string;
  items: T[];
}

const GROUPS: { id: GroupId; title: string; intro: string; statuses: string[] }[] = [
  {
    id: 'in-progress',
    title: 'In progress',
    intro: 'Work on these initiatives has begun and is not yet complete.',
    statuses: ['ongoing', 'under-development'],
  },
  {
    id: 'proposed',
    title: 'Proposed',
    intro:
      'Proposals are projects that have been written up for consideration. None has been started, reviewed or published, and nothing described here is a result.',
    statuses: ['proposed'],
  },
  {
    id: 'delivered',
    title: 'Completed and published',
    intro: 'Initiatives whose work is finished or whose outcome has been published.',
    statuses: ['completed', 'published'],
  },
  {
    id: 'archived',
    title: 'Archived',
    intro: 'Kept for the record. No longer active.',
    statuses: ['archived'],
  },
];

/** Groups initiatives by how far they have actually got. Empty groups are left out. */
export function groupInitiatives<T extends HasStatus>(items: T[]): InitiativeGroup<T>[] {
  return GROUPS.map((g) => ({
    id: g.id,
    title: g.title,
    intro: g.intro,
    items: items.filter((i) => g.statuses.includes(i.data.status)),
  })).filter((g) => g.items.length > 0);
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = (n: number) => NUMBER_WORDS[n] ?? String(n);

const STATUS_PHRASE: Record<string, string> = {
  ongoing: 'ongoing',
  'under-development': 'under development',
  proposed: 'proposed',
  completed: 'completed',
  published: 'published',
  archived: 'archived',
};
const STATUS_ORDER = ['ongoing', 'under-development', 'proposed', 'completed', 'published', 'archived'];

/** What each status label means on this site. Shown as a key, and the reason a proposal can never read as a result. */
export const STATUS_MEANING: Record<string, string> = {
  proposed: 'Written up for consideration. Not started, reviewed or published.',
  'under-development': 'Being prepared. Not yet complete, and no result has been published.',
  ongoing: 'Work is in progress and has not yet been completed.',
  completed: 'The work is finished.',
  published: 'The outcome has been published.',
  archived: 'Kept for the record. No longer active.',
};

/** The statuses in the order a reader meets them: furthest along first. */
export const STATUS_KEY_ORDER: readonly string[] = [
  'proposed',
  'under-development',
  'ongoing',
  'completed',
  'published',
  'archived',
];

const joinList = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

/**
 * One honest sentence about where the initiatives stand, computed from the data so that it can never
 * claim more than the content says.
 */
export function summariseInitiatives(items: HasStatus[]): string {
  const total = items.length;
  if (total === 0) return 'ZAC has no initiatives to list yet.';

  const byStatus = new Map<string, number>();
  for (const i of items) byStatus.set(i.data.status, (byStatus.get(i.data.status) ?? 0) + 1);

  const noun = total === 1 ? 'initiative' : 'initiatives';
  const proposed = byStatus.get('proposed') ?? 0;
  if (proposed === total) {
    return total === 1
      ? 'ZAC currently lists one initiative. It is a proposal: it has not been started, completed or published.'
      : `ZAC currently lists ${count(total)} initiatives. ${total === 2 ? 'Both are' : 'All are'} proposals: none has been started, completed or published.`;
  }

  const parts = STATUS_ORDER.filter((s) => byStatus.has(s)).map(
    (s) => `${count(byStatus.get(s)!)} ${STATUS_PHRASE[s]}`,
  );
  return `ZAC currently lists ${count(total)} ${noun}: ${joinList(parts)}.`;
}
