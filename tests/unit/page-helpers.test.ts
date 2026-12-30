import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatBytes, publicFile } from '../../src/lib/files.ts';
import { groupDocuments } from '../../src/lib/documents.ts';
import { STATUS_KEY_ORDER, STATUS_MEANING, groupInitiatives, summariseInitiatives } from '../../src/lib/initiatives.ts';
import { initiativeStatuses } from '../../src/lib/schemas.ts';

const init = (status: string, id = status) => ({ id, data: { status } });
const doc = (kind: string, archived = false, id = `${kind}${archived ? '-old' : ''}`) => ({
  id,
  data: { kind, archived },
});

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [812, '812 B'],
    [1024, '1 KB'],
    [55_000, '54 KB'],
    [2_111_284, '2.0 MB'],
    [2_232_700, '2.1 MB'],
    [15_000_000, '14 MB'],
  ])('formats %i bytes as %s', (bytes, label) => {
    expect(formatBytes(bytes)).toBe(label);
  });

  it('returns an empty label for impossible sizes rather than a wrong one', () => {
    expect(formatBytes(-1)).toBe('');
    expect(formatBytes(Number.NaN)).toBe('');
  });
});

describe('publicFile', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zac-files-'));
    mkdirSync(join(root, 'public', 'documents'), { recursive: true });
    writeFileSync(join(root, 'public', 'documents', 'a.pdf'), Buffer.alloc(3000));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reports a real file with its measured size and format', () => {
    expect(publicFile('/documents/a.pdf', root)).toEqual({ exists: true, bytes: 3000, size: '3 KB', format: 'PDF' });
  });

  it('reports a missing file as unavailable, never as a link that would break', () => {
    const f = publicFile('/documents/missing.pdf', root);
    expect(f.exists).toBe(false);
    expect(f.size).toBe('');
  });

  it('treats a directory as unavailable', () => {
    expect(publicFile('/documents/', root).exists).toBe(false);
  });

  it('refuses to look outside /public', () => {
    writeFileSync(join(root, 'secret.txt'), 'x');
    expect(publicFile('/../secret.txt', root).exists).toBe(false);
    expect(publicFile('/documents/../../secret.txt', root).exists).toBe(false);
  });
});

describe('groupInitiatives', () => {
  it('leaves out groups that have no initiatives', () => {
    const groups = groupInitiatives([init('proposed', 'a'), init('proposed', 'b')]);
    expect(groups.map((g) => g.id)).toEqual(['proposed']);
    expect(groups[0]!.items).toHaveLength(2);
  });

  it('keeps proposals apart from work that has actually started', () => {
    const groups = groupInitiatives([
      init('proposed'),
      init('ongoing'),
      init('under-development'),
      init('completed'),
      init('published'),
      init('archived'),
    ]);
    expect(groups.map((g) => g.id)).toEqual(['in-progress', 'proposed', 'delivered', 'archived']);
    expect(groups.find((g) => g.id === 'in-progress')!.items).toHaveLength(2);
    expect(groups.find((g) => g.id === 'delivered')!.items).toHaveLength(2);
  });

  it('never places a proposal in a group that implies progress', () => {
    const groups = groupInitiatives([init('proposed')]);
    expect(groups.some((g) => g.id === 'in-progress' || g.id === 'delivered')).toBe(false);
  });

  it('returns nothing for an empty list', () => {
    expect(groupInitiatives([])).toEqual([]);
  });
});

describe('summariseInitiatives', () => {
  it('says plainly when there is nothing to list', () => {
    expect(summariseInitiatives([])).toBe('ZAC has no initiatives to list yet.');
  });

  it('describes a single proposal as a proposal', () => {
    expect(summariseInitiatives([init('proposed')])).toBe(
      'ZAC currently lists one initiative. It is a proposal: it has not been started, completed or published.',
    );
  });

  it('describes two proposals without implying any progress', () => {
    expect(summariseInitiatives([init('proposed'), init('proposed')])).toBe(
      'ZAC currently lists two initiatives. Both are proposals: none has been started, completed or published.',
    );
  });

  it('describes a larger set of proposals', () => {
    expect(summariseInitiatives([init('proposed'), init('proposed'), init('proposed')])).toContain('All are proposals');
  });

  it('counts mixed statuses exactly', () => {
    expect(summariseInitiatives([init('proposed'), init('proposed'), init('ongoing'), init('completed')])).toBe(
      'ZAC currently lists four initiatives: one ongoing, two proposed and one completed.',
    );
  });

  it('uses digits beyond ten', () => {
    const many = Array.from({ length: 12 }, () => init('proposed'));
    expect(summariseInitiatives(many)).toContain('12 initiatives');
  });
});

describe('groupDocuments', () => {
  it('groups by kind in a fixed order and drops empty groups', () => {
    const groups = groupDocuments([doc('other'), doc('foundational', false, 'f1'), doc('foundational', false, 'f2')]);
    expect(groups.map((g) => g.id)).toEqual(['foundational', 'other']);
    expect(groups[0]!.items.map((d) => d.id)).toEqual(['f1', 'f2']);
  });

  it('lists archived documents last, separately from their kind', () => {
    const groups = groupDocuments([doc('foundational', true), doc('policy'), doc('foundational')]);
    expect(groups.map((g) => g.id)).toEqual(['foundational', 'policy', 'archived']);
    expect(groups[2]!.items).toHaveLength(1);
  });

  it('returns nothing for an empty library', () => {
    expect(groupDocuments([])).toEqual([]);
  });
});

describe('initiative status key', () => {
  it('explains every status the content schema allows, and nothing else', () => {
    expect(Object.keys(STATUS_MEANING).sort()).toEqual([...initiativeStatuses].sort());
    expect([...STATUS_KEY_ORDER].sort()).toEqual([...initiativeStatuses].sort());
  });

  it('never describes a proposal as started, reviewed or published', () => {
    expect(STATUS_MEANING.proposed).toMatch(/not started/i);
    expect(STATUS_MEANING.proposed).not.toMatch(/\bongoing\b|\bcompleted\b/i);
  });
});
