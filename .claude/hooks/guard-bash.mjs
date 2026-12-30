#!/usr/bin/env node
/**
 * PreToolUse hook for Bash. Blocks or asks before commands that could leak secrets, publish private data,
 * bypass Git safeguards, push to protected branches, change dependencies or touch Cloudflare/GitHub.
 * Decision logic and rationale: lib/guard.mjs (unit-tested). This is a safety net, not a security boundary.
 */
import { evaluateBash } from './lib/guard.mjs';
import { currentBranch, emit, readEvent } from './lib/io.mjs';

const event = readEvent();
if (!event) {
  emit('ask', 'guard-bash could not read the hook input: confirm this command manually.');
} else {
  const { decision, reason } = evaluateBash(event.tool_input?.command, { branch: currentBranch(event.cwd) });
  emit(decision, reason);
}
