import { getCollection, type CollectionEntry } from 'astro:content';
import { buildNow } from './format.ts';
import { isBuiltPage, isDue, isLive, isPublicProfile } from './schemas.ts';

const now = buildNow();

const byDateDesc = <T extends { data: { date: Date } }>(a: T, b: T) => b.data.date.getTime() - a.data.date.getTime();

export type Article = CollectionEntry<'articles'>;
export type Video = CollectionEntry<'videos'>;
export type Initiative = CollectionEntry<'initiatives'>;
export type Member = CollectionEntry<'team'>;
export type Announcement = CollectionEntry<'announcements'>;
export type DocumentEntry = CollectionEntry<'documents'>;

export async function getArticles(): Promise<Article[]> {
  return (await getCollection('articles', (e) => isBuiltPage.articles(e.data, now))).sort(byDateDesc);
}
export async function getVideos(): Promise<Video[]> {
  return (await getCollection('videos', (e) => isBuiltPage.videos(e.data, now))).sort(
    (a, b) => a.data.order - b.data.order || byDateDesc(a, b),
  );
}
export async function getInitiatives(): Promise<Initiative[]> {
  const rank: Record<string, number> = {
    ongoing: 0,
    'under-development': 1,
    proposed: 2,
    completed: 3,
    published: 4,
    archived: 5,
  };
  return (await getCollection('initiatives', (e) => isBuiltPage.initiatives(e.data))).sort(
    (a, b) => (rank[a.data.status] ?? 9) - (rank[b.data.status] ?? 9) || byDateDesc(a, b),
  );
}
export async function getAnnouncements(): Promise<Announcement[]> {
  return (await getCollection('announcements', (e) => isLive(e.data, now))).sort(
    (a, b) => Number(b.data.pinned) - Number(a.data.pinned) || byDateDesc(a, b),
  );
}
/**
 * Announcements are the one exception to "archived items are not built": an archived announcement stays readable,
 * listed apart, so that old links keep working and the record is kept. To withdraw one, set it to draft.
 */
export async function getArchivedAnnouncements(): Promise<Announcement[]> {
  return (await getCollection('announcements', (e) => e.data.status === 'archived' && isDue(e.data, now))).sort(
    byDateDesc,
  );
}
export async function getDocuments(): Promise<DocumentEntry[]> {
  return (await getCollection('documents', (e) => isBuiltPage.documents(e.data))).sort(
    (a, b) => Number(a.data.archived) - Number(b.data.archived) || a.data.order - b.data.order,
  );
}

export { isPublicProfile };

export async function getTeam(): Promise<Member[]> {
  return (await getCollection('team', (e) => isPublicProfile(e.data))).sort((a, b) => a.data.order - b.data.order);
}

/** Hand-written helper types for pages */
export const initiativeStatusLabel: Record<string, string> = {
  proposed: 'Proposed',
  'under-development': 'Under development',
  ongoing: 'Ongoing',
  completed: 'Completed',
  published: 'Published',
  archived: 'Archived',
};
