import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import {
  articleSchema,
  videoSchema,
  initiativeSchema,
  teamSchema,
  announcementSchema,
  documentSchema,
} from './lib/schemas.ts';

const markdown = (dir: string) => glob({ pattern: '**/*.md', base: `./content/${dir}` });

export const collections = {
  articles: defineCollection({ loader: markdown('articles'), schema: articleSchema }),
  videos: defineCollection({ loader: markdown('videos'), schema: videoSchema }),
  initiatives: defineCollection({ loader: markdown('initiatives'), schema: initiativeSchema }),
  team: defineCollection({ loader: markdown('team'), schema: teamSchema }),
  announcements: defineCollection({ loader: markdown('announcements'), schema: announcementSchema }),
  documents: defineCollection({ loader: markdown('documents'), schema: documentSchema }),
};
