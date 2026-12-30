import { describe, expect, it } from 'vitest';
import { skippedIds, verdict } from '../../scripts/lib/release.mjs';

const ids = ['build', 'privacy-dist', 'pages-build', 'pages-privacy', 'unit', 'e2e', 'a11y', 'lighthouse'];
const step = (id: string, status: string) => ({ id, status });

describe('release check', () => {
  it('passes only when every step ran and passed', () => {
    expect(verdict([step('unit', 'PASS'), step('build', 'PASS')]).code).toBe(0);
    expect(verdict([]).code).toBe(3);
  });

  it('fails when a step failed, even if another did not run', () => {
    expect(verdict([step('unit', 'FAIL'), step('build', 'NOT RUN')]).code).toBe(1);
  });

  it('reports a skipped step as incomplete, never as passed', () => {
    const outcome = verdict([step('unit', 'PASS'), step('e2e', 'NOT RUN')]);
    expect(outcome.code).toBe(3);
    expect(outcome.text).toContain('e2e');
  });

  it('rejects a skip name that matches no step', () => {
    expect([...skippedIds(['--skip=e2e,lighthouse'], ids)]).toEqual(['e2e', 'lighthouse']);
    expect(() => skippedIds(['--skip=e2etests'], ids)).toThrow(/Unknown step/);
    expect(skippedIds(['--fast'], ids).has('pages-build')).toBe(true);
  });
});
