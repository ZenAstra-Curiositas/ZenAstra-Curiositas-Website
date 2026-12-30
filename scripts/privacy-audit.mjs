#!/usr/bin/env node
/**
 * Privacy audit. `npm run build` runs it with --dist on the finished site; `npm run audit:privacy` checks the sources
 * only. --release also fails on open owner decisions and on anything that could not be read, for use before
 * publishing. The rules are in scripts/lib/privacy.mjs.
 *
 *   node scripts/privacy-audit.mjs [--dist] [--release] [--root <project folder>] [--report <file.json>]
 *   node scripts/privacy-audit.mjs --inspect <file.pdf> [--inspect <file.pdf>] [--ocr-text <private folder>]
 *
 * --inspect reads documents that are not published, page by page, and judges nothing. --ocr-text keeps the text read
 * from each page so that a person can compare it with the page; it must stay outside the published folders.
 * --report writes the findings and the status of every page, without any of the text read.
 *
 * Exit code: 0 no violations (warnings and open owner decisions are listed) · 1 violations · 2 the audit could not
 * run · 3 (--release only) nothing wrong was found, but open owner decisions still block a release.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseCli } from './lib/cli.mjs';
import { CHECKS, auditPrivacy, inspectDocuments } from './lib/privacy.mjs';

const { root, values } = parseCli('privacy-audit', {
  dist: { type: 'boolean' },
  release: { type: 'boolean' },
  inspect: { type: 'string', multiple: true },
  'ocr-text': { type: 'string' },
  report: { type: 'string' },
});
const many = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const textDir = values['ocr-text'];

/** The status of each page, so that "read" is never assumed. */
function coverage({ documents }) {
  for (const d of documents) {
    if (d.sameAs) continue;
    if (!d.pages) {
      console.log(`  document ${d.file}: not read`);
      continue;
    }
    console.log(`  document ${d.file}: ${many(d.pageCount, 'page')}, coverage ${d.coverage}`);
    for (const p of d.pages) {
      const seen = d.checkedByEye.includes(p.number) ? ', checked by eye' : '';
      console.log(`    page ${p.number}: ${p.status} (${many(p.words, 'word')}, confidence ${p.confidence}${seen})`);
    }
  }
}

function list({ errors, warnings, notes }) {
  for (const e of errors.slice(0, 60)) console.error(`  ERROR ${e.where} [${e.check}] ${e.message}`);
  if (errors.length > 60) console.error(`  … and ${errors.length - 60} more errors`);
  for (const w of warnings.slice(0, 30)) console.warn(`  warn  ${w.where} [${w.check}] ${w.message}`);
  if (warnings.length > 30) console.warn(`  … and ${warnings.length - 30} more warnings`);
  for (const note of notes) console.log(`  info  ${note}`);
}

function save(report) {
  if (!values.report) return;
  const file = path.resolve(values.report);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
}

try {
  if (values.inspect) {
    const report = await inspectDocuments({ root, files: values.inspect, textDir });
    console.log('privacy-audit: inspection of documents that are not being published');
    coverage(report);
    list(report);
    save(report);
    console.log('privacy-audit: inspected. This is not an approval: a person must still look at every page.');
  } else {
    const report = await auditPrivacy({ root, dist: values.dist, release: values.release, textDir });
    const { errors, warnings, decisions, inspected, pages } = report;
    console.log(`privacy-audit: ${values.dist ? 'sources and built site' : 'sources only (add --dist after a build)'}`);
    const areas = Object.entries(inspected).map(([area, n]) => `${area}/ ${n}`);
    console.log(`  inspected files: ${areas.join(' · ')}${values.dist ? ` (${pages} pages)` : ''}`);
    console.log(`  checks: ${CHECKS.join(' · ')}`);
    coverage(report);
    list(report);
    for (const d of decisions) {
      const effect = values.release ? 'blocks a release' : 'does not block the build';
      console.warn(`  OWNER DECISION still open (${effect}): ${d.id} "${d.title}"`);
      console.warn(`        see ${d.file}`);
    }
    save(report);
    // A release can fail for two reasons that call for different actions: a violation, or a question for the owner.
    const violations = errors.filter((e) => !/^waits for an owner decision/.test(e.message));
    const blocked = !violations.length && errors.length > 0;
    console.log(
      `privacy-audit: ${many(violations.length, 'error')}, ${many(warnings.length, 'warning')}, ` +
        `${many(decisions.length, 'open owner decision')}: ` +
        `${violations.length ? 'FAILED' : blocked ? 'BLOCKED until the owner decides' : 'passed'}`,
    );
    process.exitCode = violations.length ? 1 : blocked ? 3 : 0;
  }
} catch (err) {
  console.error(`privacy-audit: could not complete, so nothing is confirmed: ${err.message}`);
  process.exitCode = 2;
}
