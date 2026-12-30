#!/usr/bin/env node
/**
 * PostToolUse hook for Edit / Write: keeps files valid and formatted.
 *   1. content/ YAML and Markdown front matter must parse (catches an unquoted ": " before it breaks the build)
 *   2. Prettier --write (honours .prettierignore)
 *   3. ESLint on source files
 * Exit 2 sends the problem back to Claude; exit 0 is silent. A missing tool (fresh clone without node_modules)
 * never blocks work.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, relative, resolve } from 'node:path';
import { readEvent } from './lib/io.mjs';

const event = readEvent();
const file = event?.tool_input?.file_path;
if (!file) process.exit(0);

const root = resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
const abs = resolve(file);
const rel = relative(root, abs).replace(/\\/g, '/');
const skip = /(^|\/)(node_modules|dist|\.astro|reports|coverage|playwright-report|test-results)\//;
if (rel.startsWith('..') || skip.test(rel) || !existsSync(abs)) process.exit(0);

const ext = extname(rel).toLowerCase();
const problems = [];
const tool = (pkg, script) => join(root, 'node_modules', pkg, script);
const run = (script, args, timeout) =>
  existsSync(script) ? spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', timeout }) : null;
const head = (text, n) => text.trim().split('\n').slice(0, n).join('\n');

// 1. content must parse
if (rel.startsWith('content/') && ['.yml', '.yaml', '.md'].includes(ext)) {
  let YAML = null;
  try {
    YAML = createRequire(join(root, 'package.json'))('yaml');
  } catch {
    /* dependency not installed yet: skip */
  }
  if (YAML) {
    const text = readFileSync(abs, 'utf8');
    const yamlText = ext === '.md' ? (/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? null) : text;
    if (yamlText !== null) {
      const doc = YAML.parseDocument(yamlText);
      if (doc.errors.length) {
        problems.push(
          `${rel}: invalid YAML (${doc.errors[0].message.split('\n')[0]}). Quote any value that contains ": " or starts with a special character.`,
        );
      }
    }
  }
}

// 2. Prettier
if (['.astro', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.css', '.json', '.yml', '.yaml', '.html'].includes(ext)) {
  const r = run(tool('prettier', 'bin/prettier.cjs'), ['--write', '--ignore-unknown', abs], 30000);
  if (r && r.status !== 0) problems.push(`Prettier could not format ${rel}:\n${head(r.stderr || r.stdout, 12)}`);
}

// 3. ESLint
if (['.astro', '.ts', '.js', '.mjs', '.cjs'].includes(ext)) {
  const r = run(tool('eslint', 'bin/eslint.js'), ['--no-warn-ignored', '--max-warnings', '0', abs], 60000);
  if (r && r.status === 1) problems.push(`ESLint reports problems in ${rel}:\n${head(r.stdout || r.stderr, 30)}`);
}

if (problems.length) {
  process.stderr.write(`${problems.join('\n\n')}\n`);
  process.exit(2);
}
