/**
 * The public search index (dist/search-index.json). It is built from the same published content as the pages:
 * drafts, hidden profiles and internal records are never read here, and PDF files are not indexed (only their
 * catalogue descriptions). When a page gains a new public field, add it here too.
 */
import type { APIRoute } from 'astro';
import {
  getAnnouncements,
  getArchivedAnnouncements,
  getArticles,
  getDocuments,
  getInitiatives,
  getTeam,
  getVideos,
  initiativeStatusLabel,
} from '../lib/content.ts';
import {
  about,
  charter,
  contact,
  declaration,
  governance,
  identity,
  principles,
  privacy,
  roles,
  site,
  standards,
  values,
} from '../lib/data.ts';
import { plain } from '../lib/markdown.ts';
import type { SearchEntry } from '../lib/search-match.ts';
import { withBase } from '../lib/url.ts';

const join = (...parts: (string | undefined)[]) => plain(parts.filter(Boolean).join('\n\n'));
const entry = (title: string, path: string, type: string, summary: string, ...text: (string | undefined)[]) => ({
  title,
  url: withBase(path),
  type,
  summary: plain(summary),
  text: join(...text),
});

export const GET: APIRoute = async () => {
  const [current, archived, articles, videos, initiatives, documents, team] = await Promise.all([
    getAnnouncements(),
    getArchivedAnnouncements(),
    getArticles(),
    getVideos(),
    getInitiatives(),
    getDocuments(),
    getTeam(),
  ]);
  const roleText = roles.roles.map((r) => `${r.title}: ${r.responsibilities}`).join('\n');
  const principleText = principles.items.map((p) => `${p.title}: ${p.description}`).join('\n');

  const entries: SearchEntry[] = [
    entry(site.name, '/', 'Page', site.description, site.tagline, site.descriptor),
    entry(
      about.seo.title,
      '/about/',
      'Page',
      about.seo.description,
      about.intro,
      ...about.facts.map((f) => `${f.label}: ${f.value}`),
      about.history,
      about.independence,
      about.integrity,
      about.outlook,
      identity.meaning.parts.map((p) => `${p.term}: ${p.text}`).join('\n'),
      identity.meaning.combined,
      identity.purposes.items.join('\n'),
      identity.mission.lead,
      identity.mission.body,
      identity.vision.lead,
      identity.vision.body,
      values.items.map((v) => `${v.title}: ${v.text}`).join('\n'),
      principleText,
      identity.commitment.body,
    ),
    entry(
      declaration.seo.title,
      '/declaration/',
      'Founding document',
      declaration.seo.description,
      declaration.preamble,
      declaration.declaration,
      identity.mission.lead,
      identity.mission.body,
      identity.vision.lead,
      identity.vision.body,
      declaration.principlesIntro,
      principleText,
      identity.commitment.body,
      declaration.future,
      declaration.closingLine,
    ),
    entry(charter.seo.title, '/charter/', 'Founding document', charter.seo.description, charter.preamble),
    ...charter.articles.map((a) =>
      entry(
        `Charter, Article ${a.number}: ${a.title}`,
        `/charter/#article-${a.number.toLowerCase()}`,
        'Charter article',
        a.sections.map((s) => s.heading).join(', '),
        ...a.sections.map((s) => `${s.heading}. ${s.body}`),
        a.sections.some((s) => s.special === 'roles') ? roleText : '',
      ),
    ),
    entry(
      'Charter, Appendix B: Meeting schedule',
      '/charter/#appendix-b',
      'Charter article',
      'How often ZAC meets.',
      ...charter.appendixB.rows.map((r) => `${r.meeting}: ${r.frequency}, ${r.day}`),
    ),
    entry(
      'Governance',
      '/governance/',
      'Page',
      governance.seo.description,
      governance.intro,
      governance.nature,
      governance.registration,
      governance.inPlace.join('\n'),
      governance.later.join('\n'),
      governance.commitment.quote,
      governance.officeNote,
      governance.decisions.note,
      governance.membership.points.join('\n'),
      governance.accountability.points.join('\n'),
      standards.standards.map((s) => `${s.title}: ${s.text}`).join('\n'),
      roleText,
    ),
    entry(
      'Our team',
      '/team/',
      'Page',
      'The structure of ZAC: the President, the Executive Board and the general members.',
      roleText,
      team.map((m) => `${m.data.name}, ${m.data.position}`).join('\n'),
    ),
    entry(
      'Contact',
      '/contact/',
      'Page',
      contact.intro,
      ...contact.enquiries.map((e) => `${e.title}: ${e.description}`),
    ),
    entry('Initiatives', '/initiatives/', 'Page', 'Projects ZAC is proposing or developing.'),
    entry(
      'Publications',
      '/publications/',
      'Page',
      'Scientific articles, explainers and magazine issues.',
      standards.contentTypes.map((c) => c.title).join(', '),
    ),
    entry('Media', '/media/', 'Page', 'Videos and other media from ZAC.'),
    entry('Documents', '/documents/', 'Page', 'The founding documents and other official papers.'),
    entry('Announcements', '/announcements/', 'Page', 'Official notices from ZenAstra Curiositas.'),
    entry(
      privacy.seo.title,
      '/privacy/',
      'Page',
      privacy.seo.description,
      ...privacy.sections.map((s) => `${s.heading}. ${s.body}`),
    ),
    ...documents.map((d) => entry(d.data.title, `/documents/${d.id}/`, 'Document library', d.data.description)),
    ...initiatives.map((i) =>
      entry(
        i.data.title,
        `/initiatives/${i.id}/`,
        `Initiative (${initiativeStatusLabel[i.data.status] ?? i.data.status})`,
        i.data.summary,
        i.data.category,
        i.body,
        i.data.objectives.join('\n'),
      ),
    ),
    ...articles.map((a) =>
      entry(a.data.title, `/publications/${a.id}/`, a.data.type, a.data.excerpt, a.data.category, a.body),
    ),
    ...videos.map((v) =>
      entry(v.data.title, `/media/${v.id}/`, 'Video', v.data.description, v.data.category, v.data.description),
    ),
    ...current.map((a) => entry(a.data.title, `/announcements/${a.id}/`, 'Announcement', a.data.summary, a.body)),
    ...archived.map((a) =>
      entry(a.data.title, `/announcements/${a.id}/`, 'Archived announcement', a.data.summary, a.body),
    ),
  ];

  return new Response(JSON.stringify(entries), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
