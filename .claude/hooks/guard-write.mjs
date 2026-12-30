#!/usr/bin/env node
/**
 * PreToolUse hook for Edit / Write. Refuses to write secrets, personal data, forbidden files (.env, private-seed/,
 * keys, source maps) and asks before changes to the safeguards themselves (settings, hooks, CI, ignore rules).
 * Uses the same patterns as the Git pre-commit hook (scripts/lib/patterns.mjs). Matched values are never echoed.
 */
import { evaluateWrite } from './lib/guard.mjs';
import { emit, readEvent } from './lib/io.mjs';

const event = readEvent();
if (!event) {
  emit('ask', 'guard-write could not read the hook input: confirm this file change manually.');
} else {
  const input = event.tool_input ?? {};
  const content = [
    input.content,
    input.new_string,
    ...(Array.isArray(input.edits) ? input.edits.map((e) => e?.new_string) : []),
  ]
    .filter((x) => typeof x === 'string')
    .join('\n');
  const { decision, reason } = evaluateWrite({
    filePath: input.file_path,
    projectDir: process.env.CLAUDE_PROJECT_DIR || event.cwd,
    content,
  });
  emit(decision, reason);
}
