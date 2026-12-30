#!/usr/bin/env node
/**
 * Content validation: runs before every production build (`npm run build`) and on demand (`npm run validate`).
 * The rules are in scripts/lib/validate.mjs. This file always runs when started, so it cannot finish successfully
 * without having validated something.
 *
 *   node scripts/validate-content.mjs [--root <project folder>] [--quiet]
 *
 * Exit code: 0 valid (warnings allowed) · 1 content errors · 2 wrong arguments or not the project folder.
 */
import { parseCli } from './lib/cli.mjs';
import { validateContent } from './lib/validate.mjs';

const { root, values } = parseCli('validate-content', { quiet: { type: 'boolean' } });
const { errors, warnings, stats } = validateContent({ root });
if (!values.quiet) for (const w of warnings) console.warn(`  warn  ${w.file}: ${w.msg}`);
for (const e of errors) console.error(`  ERROR ${e.file}: ${e.msg}`);
console.log(`validate-content: ${stats.files} files checked, ${errors.length} error(s), ${warnings.length} warning(s)`);
if (!stats.files) console.error('validate-content: no content files were found, so nothing was validated');
process.exitCode = errors.length || !stats.files ? 1 : 0;
