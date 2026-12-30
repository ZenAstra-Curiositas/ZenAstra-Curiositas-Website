// Shared plumbing for the Claude Code hooks: read the JSON event, answer PreToolUse, look up the Git branch.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Parse the hook event from stdin. Returns null when it cannot be read. */
export function readEvent() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Answer a PreToolUse hook and exit. "allow" prints nothing, so the normal permission flow continues
 * (this hook never grants permissions on its own).
 */
export function emit(decision, reason = '') {
  if (decision !== 'allow') {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: decision,
          permissionDecisionReason: reason,
        },
      }),
    );
  }
  process.exit(0);
}

/** Current Git branch of `cwd`, or '' when unknown. */
export function currentBranch(cwd) {
  const r = spawnSync('git', ['-C', cwd || process.cwd(), 'branch', '--show-current'], {
    encoding: 'utf8',
    timeout: 3000,
  });
  return r.status === 0 ? r.stdout.trim() : '';
}
