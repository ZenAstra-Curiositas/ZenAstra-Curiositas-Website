
// Documents, pictures and OCR in the privacy audit. These tests need tesseract (English and Bengali data) and
// poppler's tools, as the audit itself does: see docs/DEVELOPMENT.md. They fail, rather than skip, without them.
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { createOcr } from '../../scripts/lib/ocr.mjs';
import { auditPrivacy, inspectDocuments } from '../../scripts/lib/privacy.mjs';
import { PDF, PEOPLE, auditFixture, markdown, sha256 } from '../helpers/audit-fixture.ts';
import { pdf, textPicture, type PdfPage } from '../helpers/pdf.ts';
import { cleanUp, tempFolder, writeFiles } from '../helpers/site.ts';

afterAll(cleanUp);

type Finding = { check: string; where: string; message: string };
const lines = (findings: Finding[]) => findings.map((f) => `[${f.check}] ${f.where}: ${f.message}`);
const has = (check: string, text: string) => expect.arrayContaining([expect.stringMatching(`^\\[${check}\\] ${text}`)]);
type Options = Parameters<typeof auditPrivacy>[0];
const audit = (root: string, options: Options = {}) =>
  auditPrivacy({ root, dist: true, site: 'https://site.example/zac', ...options });
const temporary = () => readdirSync(tmpdir()).filter((name) => name.startsWith('zac-ocr-'));

/** The fixture with another approved paper in place of the usual one. */
function withPaper(paper: Buffer, entry: Record<string, unknown> = {}, extra: Record<string, string | Buffer> = {}) {
  return auditFixture({
    'public/documents/paper.pdf': paper,
    'dist/documents/paper.pdf': paper,
    'scripts/approved-documents.json': JSON.stringify({
      documents: [{ path: 'public/documents/paper.pdf', sha256: sha256(paper), ...entry }],
    }),
    ...extra,
  });
}
const paper = async (...pages: (PdfPage | string[])[]) =>
  pdf(
    await Promise.all(pages.map(async (p) => (Array.isArray(p) ? { picture: await textPicture(p) } : (p as PdfPage)))),
  );
const PAPER = 'public/documents/paper\\.pdf';

/** A stand-in program, for the failures that a real one cannot be made to show on demand. */
function fakeTool(body: string): string {
  const file = path.join(tempFolder('zac-tool-'), 'tool');
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}
const LANGUAGES = 'if [ "$1" = "--list-langs" ]; then printf "eng\\nben\\nosd\\n"; exit 0; fi';

describe('reading the pages of a document', { timeout: 60_000 }, () => {
  it('reads a scanned page and reports what its text says, by rule and page, without repeating it', async () => {
    const scanned = await paper(
      ['A plain first page about lanterns.'],
      ['Office holders', PEOPLE.unapproved, 'Telephone +44 20 7946 0958'],
    );
    const report = await audit(withPaper(scanned));
    const found = lines(report.warnings).filter((l) => l.startsWith('[documents]'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/phone number \(page 2\)/);
    expect(found[0]).toMatch(/the name of 1 person without an approved profile \(page 2\)/);
    expect(JSON.stringify(report)).not.toContain(PEOPLE.unapproved);
    expect(JSON.stringify(report)).not.toContain('7946');
    expect(report.documents[0]).toMatchObject({ pageCount: 2, coverage: 'complete' });
    expect(report.documents[0].pages?.map((p) => p.status)).toEqual(['read', 'read']);
  });

  it('gives every page its own status, and counts an empty page as read', async () => {
    const report = await audit(withPaper(await paper(['Words on the first page only.'], {})));
    expect(report.documents[0].pages?.map((p) => p.status)).toEqual(['read', 'blank']);
    expect(lines(report.errors)).toEqual([]);
    expect(lines(report.warnings)).toEqual([]);
  });

  it('never takes a page with marks and no readable words for an empty one', async () => {
    const data = Buffer.alloc(600 * 800, 255);
    for (let y = 300; y < 500; y++) data.fill(0, y * 600 + 200, y * 600 + 400); // a black square
    const drawing = await paper(['Words on the first page.'], {
      picture: { data, width: 600, height: 800, channels: 1 },
    });
    const build = await audit(withPaper(drawing));
    expect(build.documents[0]).toMatchObject({ coverage: 'partial' });
    expect(lines(build.warnings)).toEqual(has('unverified', `${PAPER}: page 2 has marks`));
    const release = await audit(withPaper(drawing), { release: true });
    expect(lines(release.errors)).toEqual(has('unverified', `${PAPER}: page 2 has marks`));
    // A person who has looked at that page of that exact file may say so.
    const checked = await audit(withPaper(drawing, { checkedByEye: { pages: [2] } }), { release: true });
    expect(lines(checked.errors)).toEqual([]);
  });

  it('reads pale lettering on a scanned page', async () => {
    const pale = pdf([{ picture: await textPicture([PEOPLE.unapproved], { ink: '#e4e4e4', size: 60 }) }]);
    const report = await audit(withPaper(pale));
    expect(lines(report.warnings)).toEqual(has('documents', `${PAPER}: the approved copy contains: the name`));
  });

  it('cannot open a damaged file, and says so instead of passing it', async () => {
    const broken = Buffer.from('%PDF-1.7\nnot a document at all\n%%EOF\n');
    const release = await audit(withPaper(broken), { release: true });
    expect(lines(release.errors)).toEqual(has('unverified', `${PAPER}: could not be opened`));
    expect(release.documents[0]).toMatchObject({ coverage: 'none', pages: [] });
  });

  it('refuses script, actions and attached files, and reports an earlier version kept inside', async () => {
    const script = pdf([{ lines: ['Words.'] }], { catalog: '/OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >>' });
    expect(lines((await audit(withPaper(script))).errors)).toEqual(has('documents', `${PAPER}: contains`));
    const revised = Buffer.concat([pdf([{ lines: ['Words.'] }]), Buffer.from('\nstartxref\n9\n%%EOF\n')]);
    const release = await audit(withPaper(revised), { release: true });
    expect(lines(release.errors)).toEqual(has('unverified', `${PAPER}: keeps an earlier version`));
  });

  it('looks at the document properties', async () => {
    const titled = pdf([{ lines: ['Words.'] }], { info: { Author: PEOPLE.unapproved } });
    expect(lines((await audit(withPaper(titled))).warnings)).toEqual(
      has('documents', `${PAPER}: .*name of 1 person .*\\(properties\\)`),
    );
  });
});

describe('when the programs that read are missing or fail', () => {
  const release = (tools: Record<string, string>, timeout?: number) =>
    audit(auditFixture(), { release: true, ocr: { tools, timeout } });
  const missing = '/nonexistent/program';

  it.each([
    ['tesseract is not installed', { tesseract: missing }, 'page 1 was not read'],
    ['pdfinfo is not installed', { pdfinfo: missing }, 'was not opened'],
    ['pages cannot be drawn', { pdftoppm: missing }, 'page 1 was not read'],
    ['the text layer cannot be read', { pdftotext: missing }, 'page 1 was not read'],
    ['attached files cannot be listed', { pdfdetach: missing }, 'could not be checked for attached files'],
  ])('does not pass a document when %s', async (_name, tools, message) => {
    const report = await release(tools);
    expect(lines(report.errors)).toEqual(has('unverified', `${PAPER}: ${message}`));
  });

  it('does not pass a page that took too long', async () => {
    const report = await release({ tesseract: fakeTool(`${LANGUAGES}\nexec sleep 20`) }, 500);
    expect(lines(report.errors)).toEqual(has('unverified', `${PAPER}: page 1 was not read in time`));
    expect(report.documents[0].pages?.[0].status).toBe('timed-out');
  });

  it('does not pass a page when the program crashes', async () => {
    const report = await release({ tesseract: fakeTool(`${LANGUAGES}\nexit 1`) });
    expect(report.documents[0].pages?.[0].status).toBe('failed');
    expect(lines(report.errors)).toEqual(has('unverified', `${PAPER}: page 1 could not be read`));
  });

  it('says so when Bangla cannot be read, and fails a release', async () => {
    const report = await release({
      tesseract: fakeTool('[ "$1" = "--list-langs" ] && printf "eng\\nosd\\n" && exit 0\nexec tesseract "$@"'),
    });
    expect(lines(report.errors)).toEqual(has('unverified', 'OCR: Bangla script is not read'));
  });

  it('removes the page images it made, also after a failure', async () => {
    const before = temporary();
    await release({ tesseract: fakeTool(`${LANGUAGES}\nexit 1`) });
    await createOcr().pdf(path.join(auditFixture(), 'public/documents/paper.pdf'));
    expect(temporary()).toEqual(before);
  });
});

describe('text inside pictures', () => {
  const picture = async (text: string[], file: string, extra: Record<string, unknown> = {}) => {
    const { data, width, height, channels } = await textPicture(text, { width: 900, height: 320, ...extra });
    const image = await sharp(data, { raw: { width, height, channels } }).png().toBuffer();
    return auditFixture({ [`public/uploads/${file}`]: image, [`dist/uploads/${file}`]: image });
  };

  it('finds an unapproved name and personal data that only the pixels hold', async () => {
    const root = await picture([PEOPLE.unapproved, 'Ring +44 20 7946 0958'], 'notice.png');
    const errors = lines((await audit(root)).errors);
    expect(errors).toEqual(has('names', 'public/uploads/notice\\.png'));
    expect(errors).toEqual(has('photo', 'public/uploads/notice\\.png: Phone number visible'));
    expect(errors).toEqual(has('photo', 'dist/uploads/notice\\.png: Phone number visible'));
  });

  it('finds text from an unpublished draft shown in a picture', async () => {
    // Eight words in a row from the draft, the measure used for pages as well.
    const root = await picture(['Marigold tides arrive early.', 'The lantern-keepers will vote.'], 'draft.png');
    expect(lines((await audit(root)).errors)).toEqual(has('unpublished', 'dist/uploads/draft\\.png: shows text'));
  });

  it.each([
    ['tesseract is not installed', { tesseract: '/nonexistent/program' }, 'OCR: text inside \\d+ picture'],
    ['the program crashes', { tesseract: fakeTool(`${LANGUAGES}\nexit 1`) }, 'public/uploads/plain\\.png: its visible'],
  ])('does not pass a picture when %s', async (_name, tools, message) => {
    const root = await picture(['Lanterns by the quay.'], 'plain.png');
    const report = await audit(root, { release: true, ocr: { tools } });
    expect(lines(report.errors)).toEqual(has('unverified', message));
  });

  // A committed picture of an invented Bangla sentence about somebody's age: no Bangla font is needed to run this.
  const bangla = readFileSync(new URL('../fixtures/bangla-age-statement.png', import.meta.url));

  it('finds a Bangla age statement in a picture', async () => {
    const root = auditFixture({ 'public/uploads/bn.png': bangla, 'dist/uploads/bn.png': bangla });
    expect(lines((await audit(root)).errors)).toEqual(has('photo', 'public/uploads/bn\\.png: Age of an individual'));
  });

  it('finds a Bangla age statement on a scanned page', async () => {
    // Padded to the shape of the page, so that the lettering is not stretched.
    const { data, info } = await sharp(bangla)
      .extend({ bottom: Math.round((760 * 842) / 595) - 200, background: '#ffffff' })
      .toColourspace('b-w')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const page = pdf([{ picture: { data, width: info.width, height: info.height, channels: 1 } }]);
    const report = await audit(withPaper(page));
    expect(lines(report.warnings)).toEqual(has('documents', `${PAPER}: .*age of an individual \\(page 1\\)`));
  });

  it('refuses a document hidden inside a page', async () => {
    const link = `<a href="data:application/pdf;base64,${'A'.repeat(40)}">minutes</a>`;
    const root = auditFixture({ 'dist/index.html': `<!doctype html><title>x</title>${link}` });
    expect(lines((await audit(root)).errors)).toEqual(has('documents', 'dist/index\\.html: embeds a document'));
  });

  it('does not pass a picture format that it cannot read', async () => {
    const report = await audit(auditFixture({ 'public/uploads/scan.heic': 'synthetic' }), { release: true });
    expect(lines(report.errors)).toEqual(has('unverified', 'public/uploads/scan\\.heic'));
  });
});

describe('documents that are withheld', () => {
  const held = pdf([{ lines: ['An original that stays private.'] }]);
  const project = (files: Record<string, string | Buffer> = {}, stored: Buffer = held) =>
    auditFixture({
      'scripts/approved-documents.json': JSON.stringify({
        documents: [{ path: 'public/documents/paper.pdf', sha256: sha256(PDF) }],
        withheld: [{ sha256: sha256(held) }],
      }),
      'private-seed/originals.json': JSON.stringify([{ path: 'source-documents/original.pdf', sha256: sha256(held) }]),
      'source-documents/original.pdf': stored,
      ...files,
    });

  it('passes while the original stays where it is', async () => {
    expect(lines((await audit(project())).errors)).toEqual([]);
  });

  it.each(['public/uploads/minutes.pdf', 'dist/uploads/minutes.pdf', 'dist/data.bin', 'content/note.txt'])(
    'fails when a copy turns up as %s',
    async (file) => {
      const errors = lines((await audit(project({ [file]: held }))).errors);
      expect(errors).toEqual(has('documents', `${file.replace('.', '\\.')}: is a document that must not be published`));
    },
  );

  it('fails when the stored original has changed', async () => {
    const changed = Buffer.concat([held, Buffer.from('%changed\n')]);
    expect(lines((await audit(project({}, changed))).errors)).toEqual(
      has('documents', 'private-seed/originals\\.json: a stored original has changed'),
    );
  });

  it('reads a withheld document page by page on request, without approving it', async () => {
    const scanned = await paper(['Office holders', PEOPLE.unapproved]);
    const root = project({ 'source-documents/scan.pdf': scanned });
    const keep = tempFolder('zac-text-');
    const report = await inspectDocuments({ root, files: ['source-documents/scan.pdf'], textDir: keep });
    expect(report.documents[0].pages?.map((p) => p.status)).toEqual(['read']);
    expect(report.notes.join('\n')).toMatch(/the document contains: the name of 1 person .* \(page 1\)/);
    expect(report.notes.join('\n')).not.toContain(PEOPLE.unapproved);
    expect(readdirSync(path.join(keep, 'scan'))).toEqual(['page-1.txt']);
    await expect(
      inspectDocuments({ root, files: ['source-documents/scan.pdf'], textDir: path.join(root, 'public') }),
    ).rejects.toThrow(/published or committed/);
  });
});

describe('questions that stop a release', () => {
  const item = (status: string) => ({
    'content/review-register/zac-rr-901.md': markdown(
      `issueId: ZAC-RR-901\ntitle: A synthetic blocker\ncategory: test\nstatus: ${status}\nblocksRelease: true\n` +
        'description: The orchard committee has not agreed on the west field.',
    ),
  });

  it('lists the decision during a build and refuses a release until it is resolved', async () => {
    const open = auditFixture(item('unreviewed'));
    const build = await audit(open);
    expect([build.decisions.map((d) => d.id), lines(build.errors)]).toEqual([['ZAC-RR-901'], []]);
    const release = await audit(open, { release: true });
    expect(lines(release.errors)).toEqual(has('decision', '.*zac-rr-901\\.md: waits for an owner decision'));
    const settled = await audit(auditFixture(item('resolved')), { release: true });
    expect([settled.decisions, lines(settled.errors)]).toEqual([[], []]);
  });

  it('tells the command line apart: 3 when only owner decisions stand in the way', () => {
    const command = (root: string) =>
      spawnSync('node', ['scripts/privacy-audit.mjs', '--root', root, '--release'], { encoding: 'utf8' });
    const root = auditFixture(item('unreviewed'));
    writeFiles(root, { 'content/settings/note.yml': 'note: fine\n' });
    const blocked = command(root);
    expect(blocked.status, blocked.stderr).toBe(3);
    expect(blocked.stdout).toContain('BLOCKED until the owner decides');
    expect(command(auditFixture(item('resolved'))).status).toBe(0);
  });
});
