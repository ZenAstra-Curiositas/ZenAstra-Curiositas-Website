// A tiny invented project, with its "built site", for the privacy audit tests. Every person, notice, question and
// document here is made up, and everything is written to the system temp folder, never into the project.
import { createHash } from 'node:crypto';
import { pdf } from './pdf.ts';
import { tempFolder, writeFiles } from './site.ts';

export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** Invented people: a founder, a member who has not approved a profile, and one who has. */
export const PEOPLE = { founder: 'Quorin Vasterby', unapproved: 'Ondrel Pemberly', approved: 'Nell Abernathy' };

/** A draft made of short sentences, the hardest kind to recognise once it has been turned into HTML. */
export const DRAFT = {
  title: 'Harbour lantern assembly postponed',
  summary: 'The lantern assembly moves to a later week.',
  body: 'Marigold tides arrive early. The lantern-keepers will vote. Nothing is final yet. Please wait for the board. We meet by the old quay. Bring the blue ledger.',
};

/** A real, readable PDF of one page of invented text. It is plain ASCII, so it can be handled as a string. */
export const PDF = pdf([{ lines: ['Synthetic test document.', 'Nothing written here is real.'] }]).toString('latin1');
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com",
  "connect-src 'self' https://formspree.io",
  "object-src 'self'",
  "base-uri 'self'",
  "form-action 'self' https://formspree.io",
].join('; ');

export const page = (body: string, { head = '', csp = CSP } = {}): string =>
  `<!doctype html>\n<html lang="en-GB"><head><meta charset="utf-8">` +
  `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
  `<title>Fixture</title>${head}</head><body>${body}</body></html>\n`;

export const markdown = (front: string, body = ''): string => `---\n${front.trim()}\n---\n\n${body}\n`;

export const profile = (name: string, approved: boolean, extra = ''): string =>
  markdown(
    `
name: ${name}
group: general
position: General Member
published: ${approved}
consentConfirmed: ${approved}
nameVerified: ${approved}
positionVerified: ${approved}
${extra}`,
  );

export const announcement = (title: string, status: string, summary: string, body: string): string =>
  markdown(`title: ${title}\ndate: 2026-12-01\nstatus: ${status}\nsummary: ${summary}`, body);

type Files = Record<string, string | Uint8Array>;

/** A clean project. `overrides` adds or replaces files, so that each test can plant exactly one problem. */
export function auditFixture(overrides: Files = {}): string {
  const root = tempFolder('zac-audit-');
  writeFiles(root, {
    'content/settings/site.yml': `founder:\n  name: ${PEOPLE.founder}\n  showOnDocuments: true\n`,
    'content/team/member-one.md': profile(PEOPLE.unapproved, false),
    'content/team/member-two.md': profile(PEOPLE.approved, true),
    'content/announcements/library-open.md': announcement(
      'The synthetic library is open',
      'published',
      'Read the invented paper online.',
      'The synthetic library is open. Visit it whenever you like.',
    ),
    'content/announcements/lanterns.md': announcement(DRAFT.title, 'draft', DRAFT.summary, DRAFT.body),
    'content/documents/paper.md': markdown(
      'title: Synthetic paper\ndescription: A test document for the library.\nfile: /documents/paper.pdf\nvisibility: public',
    ),
    'content/review-register/zac-rr-900.md': markdown(
      'issueId: ZAC-RR-900\ntitle: A synthetic open question\ncategory: test\nstatus: unreviewed\n' +
        'description: The orchard committee has not agreed on the harvest rota for the west field.',
    ),
    'public/documents/paper.pdf': PDF,
    'scripts/approved-documents.json': JSON.stringify({
      documents: [{ path: 'public/documents/paper.pdf', sha256: sha256(PDF) }],
    }),
    'src/pages/index.astro': '---\n---\n<p>Synthetic fixture page.</p>\n',
    'dist/index.html': page(
      `<h1>Fixture home</h1><p>${PEOPLE.approved}, General Member</p>` +
        '<a href="/announcements/library-open/">The synthetic library is open</a> <a href="/documents/paper.pdf">Paper</a>',
    ),
    'dist/announcements/library-open/index.html': page(
      '<h1>The synthetic library is open</h1><p>Visit it whenever you like.</p>',
    ),
    'dist/declaration/index.html': page(`<p>Signed: ${PEOPLE.founder}, Founder</p>`),
    'dist/documents/paper.pdf': PDF,
    'dist/search-index.json': JSON.stringify([
      { title: 'Home', url: '/', type: 'Page', summary: 'Fixture', text: 'Fixture home page.' },
    ]),
    ...overrides,
  });
  return root;
}
