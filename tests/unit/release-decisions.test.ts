// The owner's decisions for publication, checked from the public files alone, so that a fresh clone can verify them.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { listFiles } from '../../scripts/lib/content-files.mjs';
import { ALLOWED_PUBLIC_EMAILS, APPROVED_STATEMENTS, checkTeamRecord } from '../../scripts/lib/patterns.mjs';
import { REPO } from '../helpers/site.ts';

const read = (file: string) => readFileSync(path.join(REPO, file), 'utf8');

describe('the owner’s publication decisions', () => {
  it('keeps the Charter eligibility condition word for word in the public edition', () => {
    const charter = JSON.stringify(YAML.parse(read('content/pages/charter.yml')));
    for (const statement of APPROVED_STATEMENTS) expect(charter).toContain(statement);
  });

  it('publishes no original document: none approved, both withheld, no location given', () => {
    const list = JSON.parse(read('scripts/approved-documents.json'));
    expect(list.documents).toEqual([]);
    expect(list.withheld).toHaveLength(2);
    for (const entry of list.withheld) expect(Object.keys(entry).sort()).toEqual(['note', 'sha256']);
    expect(listFiles(path.join(REPO, 'public'), ['.pdf'])).toEqual([]);
  });

  it('holds only team records with recorded consent', () => {
    for (const file of listFiles(path.join(REPO, 'content', 'team'), ['.md', '.mdx']))
      expect(checkTeamRecord(`content/team/${path.basename(file)}`, readFileSync(file, 'utf8'))).toEqual([]);
  });

  it('offers the one approved address, no form service and no custom domain', () => {
    expect(ALLOWED_PUBLIC_EMAILS).toEqual(['zenastracuriositas@gmail.com']);
    const contact = YAML.parse(read('content/settings/contact.yml'));
    expect(contact.formEndpoint ?? '').toBe('');
    expect(existsSync(path.join(REPO, 'public', 'CNAME'))).toBe(false);
  });
});
