// Content schemas. Erasable-syntax TypeScript only: also imported by scripts/validate-content.mjs.
import { z } from 'astro/zod';
import { parseVideoUrl } from './video.ts';

export const lifecycle = z.enum(['draft', 'published', 'archived']);

/** Links: https only, a path inside the site, an anchor or a mailto. Never javascript:/data:/http:. */
export const href = z
  .string()
  .min(1)
  .refine((v) => /^(https:\/\/\S+|\/(?!\/)\S*|mailto:\S+|#\S*)$/i.test(v), {
    message: 'Use an https:// link, a /site-path, or a mailto: address',
  });
const optionalHref = z.union([href, z.literal('')]).default('');
const link = z.object({ label: z.string().min(1), url: href });
const button = z.object({ label: z.string().min(1), url: href });
const text = z.string().default('');

/**
 * Images are held by this site (an upload in src/assets, or a file in public/). An address on another host is refused:
 * it would make a visitor's browser contact a third party just by opening a page, which the privacy notice rules out.
 * Backslashes, tabs and line breaks are refused because browsers rewrite them into other addresses.
 */
const isSitePath = (v: string) => v.startsWith('/') && !v.startsWith('//') && !/[\\\t\r\n]/.test(v);
const IMAGE_MESSAGE = 'Upload the image to this site. A web address on another host is not allowed';
// ".." would let a path climb out of the folder it claims to be in.
const climbs = (v: string) => /(^|\/)(\.|%2e){2}(\/|\?|#|$)/i.test(v);
const imagePath = z
  .string()
  .default('')
  .refine((v) => v === '' || (isSitePath(v) && !climbs(v)), { message: IMAGE_MESSAGE });

/**
 * A date written as year-month-day, optionally with a time and its zone (YAML may already have parsed it). Anything
 * else is a mistake that must not be quietly turned into another date: an empty value, "true" or a number would become
 * 1 January 1970, 30 February would become 2 March, and a time without a zone would depend on the build machine.
 */
const DATE = /^(\d{4})-(\d{2})-(\d{2})([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/;
const isDate = (v: unknown) => {
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  const match = typeof v === 'string' ? DATE.exec(v) : null;
  if (!match) return false;
  const [year, month, day] = match.slice(1, 4).map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day;
};
const date = z.preprocess((v) => (isDate(v) ? v : Number.NaN), z.coerce.date());
/** As `date`, but it may be left empty. */
const optionalDate = z.preprocess(
  (v) => (v === null || v === '' || v === undefined || isDate(v) ? v || undefined : Number.NaN),
  z.coerce.date().optional(),
);

/* ---------- Collections ---------- */

export const articleTypes = [
  'Scientific article',
  'Science explainer',
  'Magazine issue',
  'Research-oriented article',
  'Educational publication',
  'Editorial',
  'Special publication',
] as const;

export const articleSchema = z.object({
  title: z.string().min(3),
  subtitle: text,
  author: z.string().min(1),
  authorBio: text,
  date: date,
  publishDate: optionalDate,
  category: z.string().min(1),
  type: z.enum(articleTypes).default('Scientific article'),
  cover: imagePath,
  coverAlt: text,
  excerpt: text,
  featured: z.boolean().default(false),
  status: lifecycle.default('draft'),
  references: z.array(z.object({ text: z.string().min(1), url: optionalHref })).default([]),
  externalLinks: z.array(link).default([]),
  related: z.array(z.string()).default([]),
});

export const videoSchema = z.object({
  title: z.string().min(3),
  description: text,
  videoUrl: z.string().refine((v) => parseVideoUrl(v) !== null, {
    message: 'Not a valid https video link. Paste a YouTube or Vimeo link (or any https page).',
  }),
  thumbnail: imagePath, // uploaded image; without one the branded cover is shown
  thumbnailUrl: imagePath, // older field name, same rule: kept so a web address is reported, not silently dropped
  thumbnailAlt: text,
  category: z.string().min(1),
  date: date,
  publishDate: optionalDate,
  team: text, // author or production team
  duration: z
    .union([z.literal(''), z.string().regex(/^(\d{1,2}:)?\d{1,2}:\d{2}$/, 'Use mm:ss or h:mm:ss')])
    .default(''),
  featured: z.boolean().default(false),
  order: z.number().default(100),
  status: lifecycle.default('draft'),
});

export const initiativeStatuses = [
  'proposed',
  'under-development',
  'ongoing',
  'completed',
  'published',
  'archived',
] as const;
export const initiativeSchema = z.object({
  title: z.string().min(3),
  category: z.string().min(1),
  status: z.enum(initiativeStatuses).default('proposed'),
  visibility: z.enum(['public', 'hidden']).default('hidden'),
  featured: z.boolean().default(false),
  date: date,
  summary: z.string().min(1),
  cover: imagePath,
  coverAlt: text,
  objectives: z.array(z.string()).default([]),
  sources: z.array(z.string()).default([]),
  links: z.array(link).default([]),
  reviewNote: text, // shown on the detail page while a claim still needs scientific review
});

export const teamSchema = z.object({
  name: z.string().min(1),
  group: z.enum(['founder', 'executive', 'general']),
  position: z.string().min(1),
  offices: z.array(z.string()).default([]), // charter office slugs (roles.yml) this member holds
  order: z.number().default(100),
  // A profile is only public when ALL FOUR of these are true (see isPublicProfile below).
  published: z.boolean().default(false),
  consentConfirmed: z.boolean().default(false),
  nameVerified: z.boolean().default(false),
  positionVerified: z.boolean().default(false),
  photo: imagePath,
  photoAlt: text,
  interests: z.array(z.string()).default([]),
  contributions: z.array(z.string()).default([]),
  social: z.array(link).default([]),
  internalNote: text, // never rendered
});

/**
 * PRIVACY GATE. A team profile is public only when it is switched on AND the member's consent, name spelling and
 * position have all been confirmed. Everything else stays out of the site, the search index and the sitemap.
 */
export const isPublicProfile = (m: {
  published: boolean;
  consentConfirmed: boolean;
  nameVerified: boolean;
  positionVerified: boolean;
}) => m.published && m.consentConfirmed && m.nameVerified && m.positionVerified;

/* ---------- Publication rules: shared by the site (content.ts) and the privacy audit, so they cannot drift ---------- */

type Dated = { status: string; publishDate?: Date };
/** A scheduled item is due once its publish date has arrived. */
export const isDue = (d: { publishDate?: Date }, now: Date) => !d.publishDate || d.publishDate <= now;
export const isLive = (d: Dated, now: Date) => d.status === 'published' && isDue(d, now);

/**
 * Which entries of each collection get a page of their own. Drafts are never built. Archived items are not built
 * either, except announcements, which stay readable so that old links keep working.
 */
export const isBuiltPage = {
  articles: (d: Dated, now: Date) => isLive(d, now),
  videos: (d: Dated, now: Date) => isLive(d, now),
  announcements: (d: Dated, now: Date) => isLive(d, now) || (d.status === 'archived' && isDue(d, now)),
  initiatives: (d: { visibility: string }) => d.visibility === 'public',
  documents: (d: { visibility: string }) => d.visibility === 'public',
};

export const announcementSchema = z.object({
  title: z.string().min(3),
  date: date,
  publishDate: optionalDate,
  status: lifecycle.default('draft'),
  pinned: z.boolean().default(false),
  summary: z.string().min(1),
});

const documentFields = z.object({
  title: z.string().min(3),
  kind: z.enum(['foundational', 'policy', 'announcement', 'other']).default('other'),
  description: z.string().min(1),
  // Left out when the original PDF is not published: the entry then needs a web page.
  file: z
    .string()
    .regex(/^\/documents\/[A-Za-z0-9._-]+\.pdf$/, 'Must be a PDF uploaded to the documents folder')
    .optional(),
  pages: z.number().optional(),
  dateLabel: text,
  dateValue: text, // only fill when verified from the source document
  revision: text,
  verified: z.boolean().default(false),
  visibility: z.enum(['public', 'hidden']).default('hidden'),
  archived: z.boolean().default(false),
  order: z.number().default(100),
  htmlPage: optionalHref,
});
export const documentSchema = documentFields.refine((d) => d.file || d.htmlPage, {
  message: 'A document needs a PDF file or a web page (htmlPage)',
  path: ['file'],
});

export const registerStatuses = [
  'unreviewed',
  'under-review',
  'awaiting-confirmation',
  'resolved',
  'rejected',
] as const;
export const registerSchema = z.object({
  issueId: z.string().regex(/^ZAC-RR-\d{3,}$/),
  title: z.string().min(3),
  category: z.string().min(1),
  status: z.enum(registerStatuses).default('unreviewed'),
  description: z.string().min(1),
  sources: z.array(z.string()).default([]),
  conflictingVersions: z.array(z.object({ source: z.string(), value: z.string() })).default([]),
  provisionalValue: text,
  appliesTo: text, // key of a site value this issue controls (tagline, charter.adoptionDate, establishment)
  administrator: text,
  resolutionDate: optionalDate,
  blocksRelease: z.boolean().default(false), // while not resolved, the release check refuses to pass
  approvedValue: text,
  raised: date,
  auditTrail: z.array(z.object({ date, actor: z.string(), action: z.string(), note: text })).default([]),
});

/* ---------- Data files (YAML) ---------- */

export const siteSchema = z.object({
  name: z.string(),
  shortName: z.string(),
  descriptor: z.string(),
  tagline: z.string(),
  description: z.string(),
  logo: z.string().refine(isSitePath, { message: IMAGE_MESSAGE }),
  logoAlt: z.string(),
  establishment: z.object({ plannedDate: date, confirmed: z.boolean().default(false) }),
  founder: z.object({ name: z.string(), title: z.string(), showOnDocuments: z.boolean().default(false) }),
  legalNotice: z.string(),
  affiliationNotice: z.string(),
  seo: z.object({ titleTemplate: z.string(), defaultTitle: z.string() }),
});
export const navigationSchema = z.object({ items: z.array(link) });
export const footerSchema = z.object({
  columns: z.array(z.object({ title: z.string(), links: z.array(link) })),
});
export const contactSchema = z.object({
  intro: z.string(),
  formEndpoint: z
    .string()
    .default('')
    .refine((v) => v === '' || /^https:\/\/(formspree\.io\/f\/[A-Za-z0-9]+)$/.test(v), {
      message: 'Use a Formspree endpoint such as https://formspree.io/f/xxxxxxxx (or leave empty)',
    }),
  enquiries: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      email: z.union([z.literal(''), z.email()]).default(''),
    }),
  ),
  note: text,
});
export const socialSchema = z.object({
  links: z.array(
    z.object({
      platform: z.enum(['youtube', 'instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'github', 'other']),
      label: z.string(),
      url: href,
    }),
  ),
});
export const taxonomiesSchema = z.object({
  articleCategories: z.array(z.string()),
  initiativeCategories: z.array(z.string()),
  videoCategories: z.array(z.string()),
});
export const identitySchema = z.object({
  meaning: z.object({
    parts: z.array(z.object({ term: z.string(), text: z.string() })),
    combined: z.string(),
    source: z.string(),
  }),
  mission: z.object({ lead: z.string(), body: z.string(), emphasis: z.array(z.string()) }),
  vision: z.object({ lead: z.string(), body: z.string() }),
  commitment: z.object({ body: z.string() }),
  purposes: z.object({ source: z.string(), items: z.array(z.string()) }),
});
export const principlesSchema = z.object({
  items: z
    .array(z.object({ numeral: z.string(), title: z.string(), summary: z.string(), description: z.string() }))
    .length(7),
});
export const valuesSchema = z.object({
  source: z.string(),
  items: z.array(z.object({ title: z.string(), text: z.string() })).length(6),
});
export const rolesSchema = z.object({
  source: z.string(),
  roles: z.array(
    z.object({
      slug: z.string(),
      tier: z.enum(['office', 'executive', 'members']),
      title: z.string(),
      abbreviation: text,
      responsibilities: z.string(),
    }),
  ),
});
export const disciplinesSchema = z.object({
  items: z.array(z.object({ slug: z.string(), title: z.string(), text: z.string() })),
});
export const standardsSchema = z.object({
  source: z.string(),
  contentTypes: z.array(
    z.object({ title: z.string(), cadence: z.string(), area: z.enum(['publications', 'media', 'any']).default('any') }),
  ),
  standards: z.array(z.object({ title: z.string(), text: z.string() })),
});

const seo = z.object({ title: z.string(), description: z.string() });
export const aboutSchema = z.object({
  seo,
  intro: z.string(),
  // "At a glance" rows. Establishment is added by the page from the site settings, never typed here.
  facts: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).default([]),
  history: z.string(),
  independence: z.string(),
  integrity: z.string(),
  outlook: z.string(),
});
/** A part of the governance page that quotes Charter sections by id (the page fails to build on an unknown id). */
const charterRefs = z.object({ lead: z.string(), sections: z.array(z.string()) });
export const governanceSchema = z.object({
  seo,
  intro: z.string(),
  nature: z.string(),
  registration: z.string(),
  inPlace: z.array(z.string()).min(1),
  later: z.array(z.string()).min(1),
  principleNumerals: z.array(z.string()).min(1),
  commitment: z.object({ quote: z.string(), source: z.string() }),
  officeNote: z.string(),
  decisions: charterRefs.extend({ note: z.string() }),
  editorial: charterRefs.extend({ roles: z.array(z.string()) }),
  review: charterRefs,
  membership: z.object({ source: z.string(), points: z.array(z.string()) }),
  accountability: z.object({ source: z.string(), points: z.array(z.string()) }),
  continuity: charterRefs,
});
export const declarationSchema = z.object({
  seo,
  documentSlug: z.string(),
  dateLine: z.string(),
  preamble: z.string(),
  declaration: z.string(),
  principlesIntro: z.string(),
  future: z.string(),
  closingLine: z.string(),
});
const charterSection = z.object({
  id: z.string(),
  heading: z.string(),
  body: z.string().default(''),
  review: z.boolean().default(false),
  note: text, // said under the section when the web edition leaves something out
  special: z.enum(['roles']).optional(),
});
export const charterSchema = z.object({
  seo,
  documentSlug: z.string(),
  revision: z.string(),
  preamble: z.string(),
  articles: z.array(z.object({ number: z.string(), title: z.string(), sections: z.array(charterSection) })),
  appendixB: z.object({
    review: z.boolean().default(false),
    rows: z.array(z.object({ meeting: z.string(), frequency: z.string(), day: z.string() })),
  }),
});

export const privacySchema = z.object({
  seo,
  intro: z.string(),
  updated: date,
  glance: z.array(z.object({ label: z.string(), value: z.string() })).min(1),
  contactGlance: z.object({ closed: z.string(), open: z.string() }),
  sections: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
        heading: z.string(),
        body: z.string().default(''),
        special: z.enum(['contact-form', 'requests']).optional(),
      }),
    )
    .min(1),
  // Which of the two is shown depends on whether a form endpoint is configured.
  contactForm: z.object({ closed: z.string(), open: z.string(), retention: text }),
});

const section = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.object({ type: z.literal(type), enabled: z.boolean().default(true), ...shape });
const head = { eyebrow: text, heading: z.string() };
const btn = { button: button.optional() };
export const homeSchema = z.object({
  seo,
  sections: z.array(
    z.discriminatedUnion('type', [
      section('hero', {
        eyebrow: text,
        heading: z.string(),
        subheading: z.string(),
        description: z.string(),
        showTagline: z.boolean().default(true),
        primaryButton: button.optional(),
        secondaryButton: button.optional(),
      }),
      section('introduction', { ...head, body: z.string(), ...btn }),
      section('mission', head),
      section('vision', head),
      section('principles', { ...head, intro: text, ...btn }),
      section('disciplines', { ...head, intro: text }),
      section('initiatives', { ...head, intro: text, limit: z.number().default(3), ...btn }),
      section('publications', {
        ...head,
        intro: text,
        emptyTitle: text,
        emptyText: text,
        limit: z.number().default(3),
        ...btn,
      }),
      section('videos', {
        ...head,
        intro: text,
        emptyTitle: text,
        emptyText: text,
        limit: z.number().default(3),
        ...btn,
      }),
      section('announcements', { ...head, intro: text, limit: z.number().default(3), ...btn }),
      section('structure', { ...head, intro: text, ...btn, secondaryButton: button.optional() }),
      section('declaration', { ...head, intro: text, ...btn }),
      section('closing', { statement: z.string(), subtext: text, ...btn }),
    ]),
  ),
});
export type HomeSection = z.infer<typeof homeSchema>['sections'][number];
