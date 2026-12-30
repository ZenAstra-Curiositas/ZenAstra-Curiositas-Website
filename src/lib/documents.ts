// Pure presentation logic for the document library (no Astro imports, so it can be unit-tested).

export interface DocLike {
  data: { kind: string; archived: boolean };
}

export type DocGroupId = 'foundational' | 'policy' | 'announcement' | 'other' | 'archived';

export interface DocGroup<T> {
  id: DocGroupId;
  title: string;
  items: T[];
}

export const kindLabel: Record<string, string> = {
  foundational: 'Foundational document',
  policy: 'Policy',
  announcement: 'Official announcement',
  other: 'Document',
};

const GROUPS: { id: DocGroupId; title: string }[] = [
  { id: 'foundational', title: 'Foundational documents' },
  { id: 'policy', title: 'Policies' },
  { id: 'announcement', title: 'Official announcements' },
  { id: 'other', title: 'Other documents' },
];

/** Groups the library by kind; anything archived is listed last, on its own. Empty groups are left out. */
export function groupDocuments<T extends DocLike>(items: T[]): DocGroup<T>[] {
  const live = GROUPS.map((g) => ({
    ...g,
    items: items.filter((d) => !d.data.archived && d.data.kind === g.id),
  }));
  const archived = {
    id: 'archived' as const,
    title: 'Archived documents',
    items: items.filter((d) => d.data.archived),
  };
  return [...live, archived].filter((g) => g.items.length > 0);
}
