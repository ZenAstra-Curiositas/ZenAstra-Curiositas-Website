// Regression tests for the privacy audit. Each test plants one invented problem in a small temporary project and
// expects the audit to find it. Sensitive-looking values are put together at run time, so that no scanner (or person)
// mistakes this file for a real one.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { auditPrivacy } from '../../scripts/lib/privacy.mjs';
import {
  CSP,
  DRAFT,
  PDF,
  PEOPLE,
  PNG,
  announcement,
  auditFixture,
  markdown,
  page,
  profile,
  sha256,
} from '../helpers/audit-fixture.ts';
import { REPO, cleanUp, tempFolder, writeFiles } from '../helpers/site.ts';

const NOW = new Date('2026-12-19T12:00:00Z');
const SITE = 'http://localhost:4321';
const audit = (root: string, options: { release?: boolean } = {}) =>
  auditPrivacy({ root, dist: true, site: SITE, now: NOW, ...options });
const lines = (findings: { check: string; where: string; message: string }[]) =>
  findings.map((f) => `[${f.check}] ${f.where}: ${f.message}`);
const errorsOf = async (files: Record<string, string | Uint8Array>) => lines((await audit(auditFixture(files))).errors);
const has = (check: string, where: string) =>
  expect.arrayContaining([expect.stringMatching(new RegExp(`^\\[${check}\\] ${where}`))]);
const home = (body: string, options = {}) => ({ 'dist/index.html': page(body, options) });
const index = (entries: object[]) => ({ 'dist/search-index.json': JSON.stringify(entries) });
const searchEntry = (text: string) => ({ title: 'Page', url: '/', type: 'Page', summary: 'x', text });
const published = (body: string) => ({
  'content/announcements/note.md': announcement('A notice', 'published', 'A notice.', body),
});
const t = (...parts: string[]) => parts.join('');

afterAll(cleanUp);

describe('a clean project', { timeout: 60_000 }, () => {
  it('passes without errors, warnings or open decisions', async () => {
    const report = await audit(auditFixture());
    expect(lines(report.errors)).toEqual([]);
    expect(lines(report.warnings)).toEqual([]);
    expect(report.decisions).toEqual([]);
  });

  it('accepts everything a real page legitimately does', async () => {
    const canonical = `<link rel="canonical" href="${SITE}/"><meta property="og:image" content="${SITE}/og.png">`;
    const jsonLd = '<script type="application/ld+json">{"@context":"https://schema.org"}</script>';
    const body = [
      '<a href="https://example.org/further-reading" rel="noopener">Further reading</a>',
      '<button data-embed="https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0">Play video</button>',
      '<form action="https://formspree.io/f/abcdwxyz" method="post"><button>Send</button></form>',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0121 4567 8901z"/></svg>',
      `<p>${PEOPLE.approved}. Membership is open to anyone who shares a passion for science.</p>`,
      '<p>The age of the universe is about 13.8 billion years. It has an age of 4.5 billion. Pages 12–14 explain.</p>',
      '<img src="/uploads/photo.png" alt="A test square">',
    ].join('\n');
    const errors = await errorsOf({
      ...home(body, { head: canonical + jsonLd }),
      'public/uploads/photo.png': PNG,
      'dist/uploads/photo.png': PNG,
      'dist/og.png': PNG,
      'dist/_astro/app.abc123.js': 'const h="https://player.vimeo.com/video/1";export const a=/\\/\\/[a-z]+/;//ok\n',
      'dist/_astro/site.abc123.css': '.a{background:url(data:image/png;base64,AAAA)}',
      'dist/fonts/serif.woff2': Buffer.from('wOF2\0\0\0\0', 'latin1'), // a font must really be a font
      'dist/favicon.ico': PNG,
      'dist/sitemap-0.xml': `<?xml version="1.0"?><urlset><url><loc>${SITE}/</loc></url></urlset>`,
      'dist/robots.txt': `User-agent: *\nSitemap: ${SITE}/sitemap-0.xml\n`,
      'dist/site.webmanifest': '{"name":"Fixture","icons":[]}',
      'dist/CNAME': 'example.org\n',
    });
    expect(errors).toEqual([]);
  });
});

describe('nothing about members’ ages', { timeout: 60_000 }, () => {
  it('rejects a membership rule that sets a birth date, on a built page', async () => {
    const rule = t('Membership is open to students born ', 'on or before 31 December 2013.');
    expect(await errorsOf(home(`<p>${rule}</p>`))).toEqual(has('personal-data', 'dist/index\\.html'));
  });
});

describe('personal data and secrets', () => {
  it.each([
    ['an e-mail address', t('Write to ondine', '@', 'pupils.test today.')],
    ['an international phone number', t('Ring +44 20 ', '7946 0958.')],
    ['a national London number', t('Ring 020 ', '7946 0958.')],
    ['a national mobile number', t('Text 07700 ', '900123.')],
    ['a hyphenated mobile number', t('Text 01700', '-000000.')],
    ['a telephone link', t('<a href="tel:', '+442079460958">Call</a>')],
    ['an age', t('A ', '15-year-old presenter.')],
    ['an age range', t('For members ', 'ages 15', '–17.')],
    ['a minimum age', t('Open from the ', 'age of 14.')],
    ['a birth date', t('She was born ', 'on 3 May.')],
    ['an identification number', t('Quote student ', 'id 20260117.')],
    ['a home address', t('Send it to the home ', 'address.')],
  ])('finds %s in a source file', async (_name, value) => {
    expect(await errorsOf(published(value))).toEqual(has('personal-data', 'content/announcements/note.md'));
  });

  it('finds personal data that only appears in the built site', async () => {
    const errors = await errorsOf(home(t('<p>Write to ondine', '@', 'pupils.test</p>')));
    expect(errors).toEqual(has('personal-data', 'dist/index.html'));
  });

  it.each([
    ['content/settings/extra.yml', t('token: ghp', '_', 'Z'.repeat(36))],
    ['src/scripts/config.ts', t("const api_key = '", 'k'.repeat(24), "';")],
    ['public/notes.txt', t('-----BEGIN ', 'PRIVATE KEY-----')],
    // Minified output is one very long line: it must still be read.
    ['dist/_astro/app.abc123.js', t('a();'.repeat(9000), 'const x="ghp', '_', 'Y'.repeat(36), '";')],
  ])('finds a secret in %s', async (file, value) => {
    const errors = await errorsOf({ [file]: value });
    expect(errors).toEqual(has('personal-data', file.replace(/\./g, '\\.')));
    expect(errors.join('\n')).not.toMatch(/ZZZZ|YYYY|kkkk/);
  });
});

describe('unpublished material', () => {
  const lanterns = 'the unpublished entry content/announcements/lanterns\\.md';
  const leak = 'Nothing is final yet. Please wait for the board. We meet by the old quay.';

  it('rejects a page built for a draft', async () => {
    const errors = await errorsOf({ 'dist/announcements/lanterns/index.html': page('<p>Soon.</p>') });
    expect(errors).toEqual(has('unpublished', 'dist/announcements/lanterns/index\\.html: is a page'));
  });

  it('rejects a link to a draft', async () => {
    const errors = await errorsOf(home('<a href="/announcements/lanterns/">Soon</a>'));
    expect(errors).toEqual(has('unpublished', 'dist/index\\.html: links to'));
  });

  it.each([
    ['its title', `<meta name="description" content="${DRAFT.title}">`],
    ['a few short sentences of its body', `<p>${leak}</p>`],
    [
      'its body with inline markup',
      '<p>Nothing is <em>final</em> yet. Please <a href="/">wait</a> for the board. We meet by the old quay.</p>',
    ],
    [
      'its body in another form of punctuation',
      '<p>Nothing is final yet — please wait for the board… we meet by the old quay</p>',
    ],
  ])('finds %s on a published page', async (_name, html) => {
    expect(await errorsOf(home(html))).toEqual(has('unpublished', `dist/index\\.html: contains text from ${lanterns}`));
  });

  it('finds draft text in the search index', async () => {
    const errors = await errorsOf(index([searchEntry(`Home.\n${leak}`)]));
    expect(errors).toEqual(has('unpublished', 'dist/search-index\\.json: contains text from'));
  });

  it.each([
    [
      'content/articles/x.md',
      'title: An unfinished piece\ntype: Explainer\ndate: 2026-12-01\nexcerpt: x\nstatus: draft',
    ],
    ['content/initiatives/x.md', 'title: A hidden initiative\nsummary: Synthetic.\nvisibility: hidden'],
  ])('treats %s as unpublished', async (file, front) => {
    const body = 'Cobalt herons drift over the salt marsh at dawn and nobody is told until spring.';
    const errors = await errorsOf({ [file]: markdown(front, body), ...home(`<p>${body}</p>`) });
    expect(errors).toEqual(has('unpublished', 'dist/index\\.html'));
  });

  it('keeps internal notes and register entries off the site', async () => {
    const note = 'Waiting for the signed consent form before anything goes live.';
    const errors = await errorsOf({
      'content/team/member-two.md': profile(PEOPLE.approved, true, `internalNote: ${note}`),
      ...home(`<p>${note}</p><p>ZAC-RR-900</p><p>The orchard committee has not agreed on the harvest rota.</p>`),
    });
    expect(errors).toEqual(has('unpublished', 'dist/index\\.html: contains text from an internal note'));
    expect(errors).toEqual(has('unpublished', 'dist/index\\.html: contains text from the internal review register'));
    expect(errors).toEqual(has('internal', 'dist/index\\.html'));
  });
});

describe('people without an approved profile', () => {
  const [given, family] = PEOPLE.unapproved.split(' ');

  it.each([
    ['on a page', `<p>${PEOPLE.unapproved}</p>`],
    ['split between elements', `<p><span>${given}</span> <span>${family}</span></p>`],
    ['as "Family, Given"', `<p>${family}, ${given}</p>`],
    ['in an attribute', `<img src="data:," alt="${PEOPLE.unapproved}">`],
    ['with a soft hyphen inside', `<p>${given} ${family!.slice(0, 3)}&shy;${family!.slice(3)}</p>`],
  ])('finds the name %s', async (_name, html) => {
    expect(await errorsOf(home(html))).toEqual(has('names', 'dist/index\\.html'));
  });

  it('finds a name written without its accents', async () => {
    const errors = await errorsOf({
      'content/team/member-three.md': profile('Zéphyrine Oduyà', false),
      ...home('<p>Zephyrine Oduya</p>'),
    });
    expect(errors).toEqual(has('names', 'dist/index\\.html'));
  });

  it('says what it could not check where there are no private records, without failing', async () => {
    const bare = await audit(auditFixture(home('<p>Hello</p>')));
    expect(bare.notes.join('\n')).toMatch(/no private records here/);
    expect(bare.warnings).toEqual([]);
    const kept = await audit(auditFixture({ 'private-seed/README.md': 'x', ...home('<p>Hello</p>') }));
    expect(kept.notes.join('\n')).not.toMatch(/no private records here/);
  });

  it('also uses the draft profiles and register notes kept in private-seed/', async () => {
    const note = 'The lighthouse keeper has not yet returned the signed form to the committee.';
    const errors = await errorsOf({
      'private-seed/team/draft.md': profile('Thaddeus Quillfeather', true),
      'private-seed/register/zac-rr-901.md': markdown(
        'issueId: ZAC-RR-901\ntitle: Synthetic\ncategory: c\ndescription: d\nraised: 2026-12-01',
        note,
      ),
      ...home(`<p>Thaddeus Quillfeather</p><p>${note}</p>`),
    });
    expect(errors).toEqual(has('names', 'dist/index\\.html'));
    expect(errors).toEqual(has('unpublished', 'dist/index\\.html: contains text from the internal review register'));
  });

  it('finds their biography', async () => {
    const bio = 'Keeps the observatory log. Likes moths. Runs the Tuesday table.';
    const errors = await errorsOf({
      'content/team/member-one.md': markdown(
        `name: ${PEOPLE.unapproved}\ngroup: general\nposition: Member\npublished: false`,
        bio,
      ),
      ...home(`<p>${bio}</p>`),
    });
    expect(errors).toEqual(has('unpublished', 'dist/index\\.html: contains text from a team profile'));
  });

  it('finds their photograph, also when a published page uses it', async () => {
    const errors = await errorsOf({
      'content/team/member-one.md': profile(PEOPLE.unapproved, false, 'photo: /uploads/portrait-7.png'),
      'public/uploads/portrait-7.png': PNG,
      'dist/uploads/portrait-7.png': PNG,
      ...home('<img src="/uploads/portrait-7.png" alt="">'),
    });
    expect(errors).toEqual(has('photo', 'dist/uploads/portrait-7\\.png: is the photograph'));
  });

  it('finds an optimised copy of their photograph', async () => {
    // A real image: with an unreadable stand-in, "could not be checked" would satisfy the test by accident.
    const webp = await sharp(PNG).webp().toBuffer();
    const errors = await errorsOf({
      'content/team/member-one.md': profile(PEOPLE.unapproved, false, 'photo: /src/assets/uploads/portrait-7.png'),
      'src/assets/uploads/portrait-7.png': PNG,
      'dist/_astro/portrait-7.Bx12_Z9.webp': webp,
      ...home('<img src="/_astro/portrait-7.Bx12_Z9.webp" alt="">'),
    });
    expect(errors).toEqual([expect.stringMatching(/^\[photo\] dist\/_astro\/portrait-7\..*: is the photograph/)]);
  });

  it('masks the name when it is part of a file name', async () => {
    const file = `dist/uploads/${given}-${family}.png`.toLowerCase();
    const errors = await errorsOf({ [file]: PNG, ...home(`<img src="/uploads/${path.basename(file)}" alt="">`) });
    expect(errors).toEqual(has('names', 'dist/uploads/‹name›'));
    expect(errors.join('\n').toLowerCase()).not.toContain(family!.toLowerCase());
  });
});

describe('images', () => {
  const jpeg = (exif: Record<string, Record<string, string>>) =>
    sharp({ create: { width: 4, height: 4, channels: 3, background: '#002147' } })
      .withExif(exif)
      .jpeg()
      .toBuffer();
  const publish = (data: Buffer) => ({
    'public/uploads/photo.jpg': data,
    'dist/uploads/photo.jpg': data,
    ...home('<img src="/uploads/photo.jpg" alt="">'),
  });

  it('rejects a photograph that records where it was taken', async () => {
    const data = await jpeg({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '1/1 2/1 3/1' } });
    expect(await errorsOf(publish(data))).toEqual(has('photo', 'dist/uploads/photo\\.jpg'));
  });

  it('reads the text stored inside a photograph', async () => {
    const data = await jpeg({ IFD0: { Artist: PEOPLE.unapproved } });
    const errors = await errorsOf(publish(data));
    expect(errors).toEqual(has('names', 'dist/uploads/photo\\.jpg'));
    expect(errors.join('\n')).not.toContain(PEOPLE.unapproved);
  });

  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://tracker.test/a.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://fonts.test/a.css";</style></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#x73;cript:x()"><text>x</text></a></svg>',
  ])('rejects the active SVG %s', async (svg) => {
    expect(await errorsOf({ 'public/art.svg': svg })).toEqual(has('svg', 'public/art\\.svg'));
  });

  it('rejects an uploaded file that no page uses', async () => {
    const errors = await errorsOf({ 'dist/uploads/stray.png': PNG });
    expect(errors).toEqual(has('uploads', 'dist/uploads/stray\\.png'));
  });
});

describe('documents', () => {
  it('rejects a source document that differs from the approved copy', async () => {
    const errors = await errorsOf({ 'public/documents/paper.pdf': `${PDF}changed` });
    expect(errors).toEqual(has('documents', 'public/documents/paper\\.pdf: differs'));
  }, 60_000);

  it('rejects a built document that differs from the approved copy', async () => {
    const errors = await errorsOf({ 'dist/documents/paper.pdf': `${PDF}changed` });
    expect(errors).toEqual(has('documents', 'dist/documents/paper\\.pdf'));
  });

  it('rejects a new document that has not been approved, even with a library entry', async () => {
    const errors = await errorsOf({
      'public/documents/new.pdf': `${PDF}new`,
      'content/documents/new.md': markdown(
        'title: New paper\ndescription: x\nfile: /documents/new.pdf\nvisibility: public',
      ),
    });
    expect(errors).toEqual(has('documents', 'public/documents/new\\.pdf: is not an approved document'));
  });

  it('rejects a document whose library entry is hidden, because the file would still be published', async () => {
    const errors = await errorsOf({
      'content/documents/paper.md': markdown(
        'title: Synthetic paper\ndescription: x\nfile: /documents/paper.pdf\nvisibility: hidden',
      ),
    });
    expect(errors).toEqual(has('documents', 'public/documents/paper\\.pdf: is published although'));
  });

  it.each([
    ['dist/export.txt', PDF],
    ['dist/export.json', 'PK\u0003\u0004word/document.xml'],
  ])('rejects a document disguised as %s', async (file, content) => {
    expect(await errorsOf({ [file]: content })).toEqual(has('files', file.replace('.', '\\.')));
  });

  it('lists an open owner decision, and stops a release while it is open', async () => {
    const approved = (status: string) => ({
      'scripts/approved-documents.json': JSON.stringify({
        documents: [{ path: 'public/documents/paper.pdf', sha256: sha256(PDF), openDecision: 'ZAC-RR-900' }],
      }),
      'content/review-register/zac-rr-900.md': markdown(
        `issueId: ZAC-RR-900\ntitle: A synthetic open question\ncategory: test\nstatus: ${status}\ndescription: x`,
      ),
    });
    for (const status of ['unreviewed', 'under-review', 'awaiting-confirmation', 'rejected']) {
      const report = await audit(auditFixture(approved(status)));
      expect(
        report.decisions.map((d) => d.id),
        status,
      ).toEqual(['ZAC-RR-900']);
      expect(lines(report.errors)).toEqual([]);
      const release = await audit(auditFixture(approved(status)), { release: true });
      expect(lines(release.errors)).toEqual(has('documents', 'public/documents/paper\\.pdf: waits for'));
    }
    const settled = await audit(auditFixture(approved('resolved')), { release: true });
    expect([settled.decisions, lines(settled.errors)]).toEqual([[], []]);
  });
});

describe('the search index', () => {
  it.each([
    ['points at a document', [{ ...searchEntry('x'), url: '/documents/paper.pdf' }]],
    ['holds raw document content', [searchEntry('%PDF-1.4 stream /FlateDecode')]],
    ['names someone unapproved', [searchEntry(PEOPLE.unapproved)]],
  ])('is rejected when it %s', async (_name, entries) => {
    const errors = await errorsOf(index(entries));
    expect(errors.join('\n')).toContain('dist/search-index.json');
  });

  it('must exist and be a list', async () => {
    expect(await errorsOf({ 'dist/search-index.json': '{}' })).toEqual(has('search', 'dist/search-index\\.json'));
  });
});

describe('forbidden files and links between files', () => {
  it.each([
    'notes.md',
    '.env',
    'data.sqlite',
    'app.js.map',
    'backup.zip',
    'clip.mp4',
    'blob.bin',
    'scan.heic',
    'settings.yml',
    'Thumbs.db',
  ])('rejects dist/%s', async (name) => {
    const errors = await errorsOf({ [`dist/${name}`]: 'x' });
    expect(errors.join('\n')).toContain(`dist/${name}`);
  });

  it('rejects a symbolic link in a source folder', async () => {
    const root = auditFixture();
    const outside = tempFolder();
    writeFiles(outside, { 'private.md': 'x' });
    symlinkSync(path.join(outside, 'private.md'), path.join(root, 'content', 'linked.md'));
    mkdirSync(path.join(root, 'public'), { recursive: true });
    symlinkSync(outside, path.join(root, 'public', 'linked'), 'dir');
    const errors = lines((await audit(root)).errors);
    expect(errors).toEqual(has('files', 'content/linked\\.md: symbolic link'));
    expect(errors).toEqual(has('files', 'public/linked: symbolic link'));
  });

  it('rejects a symbolic link in the built site and does not read through it', async () => {
    const root = auditFixture();
    const outside = tempFolder();
    writeFiles(outside, { 'private.txt': t('ghp', '_', 'Q'.repeat(36)), 'folder/a.txt': 'x' });
    symlinkSync(path.join(outside, 'private.txt'), path.join(root, 'dist', 'linked.txt'));
    symlinkSync(path.join(outside, 'folder'), path.join(root, 'dist', 'linked'), 'dir');
    const errors = lines((await audit(root)).errors);
    expect(errors).toEqual(has('files', 'dist/linked\\.txt: symbolic link'));
    expect(errors).toEqual(has('files', 'dist/linked: symbolic link'));
    expect(errors.filter((e) => e.includes('linked')).every((e) => e.includes('symbolic link'))).toBe(true);
  });
});

describe('requests to other sites', () => {
  it.each([
    '<script src="https://cdn.test/x.js"></script>',
    '<img src="//tracker.test/pixel.gif" alt="">',
    '<img srcset="https://cdn.test/a.png 2x" src="/a.png" alt="">',
    '<link rel="preconnect" href="https://fonts.test">',
    '<link rel="preload" as="image" imagesrcset="https://cdn.test/a.png 1x">',
    '<iframe src="https://maps.test/embed"></iframe>',
    '<iframe srcdoc="&lt;img src=https://tracker.test/a.png&gt;"></iframe>',
    '<a href="/" ping="https://collector.test/p">Home</a>',
    '<svg><filter><feImage href="https://cdn.test/a.png"/></filter></svg>',
    '<form action="https://collector.test/send" method="post"></form>',
    '<meta http-equiv="refresh" content="0; url=https://elsewhere.test/">',
    '<div style="background:url(https://cdn.test/a.png)"></div>',
    '<style>@import "https://fonts.test/a.css";</style>',
    '<script>fetch("https://collector.test/x")</script>',
    "<script>fetch('//collector.test/x')</script>",
    "<script>new WebSocket('wss://collector.test/')</script>",
  ])('rejects %s', async (html) => {
    expect(await errorsOf(home(html))).toEqual(has('third-party', 'dist/index\\.html'));
  });

  it.each([
    ['dist/_astro/a.abc.css', '.a{background:url("https://cdn.test/a.png")}'],
    ['dist/_astro/a.abc.js', 'navigator.sendBeacon("https://collector.test")'],
    ['dist/_astro/a.abc.js', 'import("//cdn.test/lib.js")'],
  ])('rejects one in %s: %s', async (file, content) => {
    expect(await errorsOf({ [file]: content })).toEqual(has('third-party', file.replaceAll('.', '\\\\.')));
  });

  it.each([
    ['no policy at all', ''],
    ['any script', CSP.replace("script-src 'self'", 'script-src *')],
    ['inline scripts', CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")],
    ['another host for connections', CSP.replace("connect-src 'self'", "connect-src 'self' https://collector.test")],
    ['any frame', CSP.replace("frame-src 'self'", "frame-src https: 'self'")],
    ['any form target', CSP.replace("form-action 'self' https://formspree.io", 'form-action *')],
    ['no form rule', CSP.replace("; form-action 'self' https://formspree.io", '')],
    ['no base rule', CSP.replace("; base-uri 'self'", '')],
    ['a looser element rule', `${CSP}; script-src-elem * 'unsafe-inline'`],
    ['fonts from anywhere', CSP.replace("font-src 'self'", 'font-src https:')],
    ['data: scripts', CSP.replace("script-src 'self'", "script-src 'self' data:")],
  ])('rejects a security policy that allows %s', async (_name, csp) => {
    const errors = await errorsOf(home('<p>x</p>', { csp }));
    expect(errors).toEqual(has('security-policy', 'dist/index\\.html'));
  });
});

describe('privacy-audit command', { timeout: 60_000 }, () => {
  const run = (args: string[]) =>
    spawnSync(process.execPath, [path.join(REPO, 'scripts', 'privacy-audit.mjs'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, SITE_URL: '' },
    });

  it('exits 0 for a clean project and says what it looked at', () => {
    const result = run(['--dist', '--root', auditFixture()]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/inspected files: content\/ \d+/);
    expect(result.stdout).toContain('0 errors, 0 warnings, 0 open owner decisions: passed');
  });

  it('exits 1 on a violation, without printing the name or the secret it found', () => {
    const token = t('ghp', '_', 'W'.repeat(36));
    const root = auditFixture({ ...home(`<p>${PEOPLE.unapproved}</p>`), 'public/a.txt': token });
    const result = run(['--dist', '--root', root]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('FAILED');
    const output = result.stdout + result.stderr;
    expect(output).not.toContain(PEOPLE.unapproved);
    expect(output).not.toContain(token);
  });

  it('exits 2, never "passed", when it cannot do the job', () => {
    const noBuild = auditFixture();
    rmSync(path.join(noBuild, 'dist'), { recursive: true });
    for (const args of [['--dist', '--root', noBuild], ['--root', tempFolder()], ['--root'], ['--nonsense']]) {
      const result = run(args);
      expect(result.status, args.join(' ')).toBe(2);
      expect(result.stdout).not.toContain('passed');
    }
  });
});
