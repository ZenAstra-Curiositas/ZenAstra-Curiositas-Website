// The decisions behind scripts/release-check.mjs, kept apart so that they can be tested.

/** `--skip=a,b` → the ids to skip. An id that matches no step is an error: a typo must not look like a skip. */
export function skippedIds(args, ids) {
  const list = (args.find((a) => a.startsWith('--skip='))?.slice(7) ?? '').split(',').filter(Boolean);
  if (args.includes('--fast')) list.push('build', 'privacy-dist', 'pages-build', 'pages-privacy');
  if (args.includes('--fast')) list.push('e2e', 'a11y', 'lighthouse');
  const unknown = list.filter((id) => !ids.includes(id));
  if (unknown.length) throw new Error(`Unknown step: ${unknown.join(', ')}. Steps are: ${ids.join(', ')}`);
  return new Set(list);
}

/** Exit code 0 only when every step ran and passed: 1 when one failed, 3 when one did not run. */
export function verdict(results) {
  const failed = results.filter((r) => r.status === 'FAIL');
  const notRun = results.filter((r) => r.status !== 'PASS' && r.status !== 'FAIL');
  if (failed.length) return { code: 1, text: `NOT READY: ${failed.length} check(s) failing` };
  if (!results.length || notRun.length)
    return {
      code: 3,
      text: `INCOMPLETE: every executed check passed, but ${notRun.length} did not run (${notRun.map((r) => r.id).join(', ')}). Do not treat this as validated`,
    };
  return { code: 0, text: 'ALL CHECKS PASSED: ready for human review. This script never deploys, pushes or merges' };
}
