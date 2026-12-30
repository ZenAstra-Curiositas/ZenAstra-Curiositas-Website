import { describe, expect, it } from 'vitest';
import { checkPath, checkRepository, isProtectedBranch, scanText } from '../../scripts/lib/patterns.mjs';

// Secret-shaped strings are assembled at run time so this file never contains one.
const fake = {
  github: 'ghp_' + 'A1b2'.repeat(9),
  githubFine: 'github_pat_' + 'Ab1_'.repeat(8),
  aws: 'AKIA' + 'ABCDEFGHIJKLMNOP',
  anthropic: 'sk-ant-' + 'x9'.repeat(15),
  privateKey: '-----BEGIN ' + 'RSA PRIVATE KEY-----',
  assigned: 'client_secret: "' + 'q7'.repeat(12) + '"',
};
const ids = (text: string, path = 'content/x.md') => scanText(text, { path }).map((f) => f.id);

describe('secret detection', () => {
  it.each(Object.entries(fake))('detects a %s credential', (_name, value) => {
    expect(scanText(`value = ${value}`, { path: 'src/x.ts' }).length).toBeGreaterThan(0);
  });
  it('never echoes the matched value in a finding', () => {
    expect(JSON.stringify(scanText(fake.github, { path: 'src/x.ts' }))).not.toContain(fake.github);
  });
  it('ignores references to secrets that are not secrets', () => {
    for (const ok of [
      'clientSecret: env.GITHUB_CLIENT_SECRET',
      'token: ${{ secrets.GITHUB_TOKEN }}',
      "password: 'your-password-here'",
      'secret = process.env.SECRET_VALUE',
    ]) {
      expect(scanText(ok, { path: 'src/x.ts' }), ok).toEqual([]);
    }
  });
  it('checks secrets even in files exempt from personal-data rules', () => {
    expect(scanText(fake.github, { path: 'tests/x.ts' }).length).toBeGreaterThan(0);
  });
});

describe('personal-data detection', () => {
  it('flags email addresses for owner review, except reserved example domains', () => {
    expect(ids('write to someone@school.example.net.au')).toContain('email');
    expect(ids('write to someone@example.org')).not.toContain('email');
  });
  it('accepts the approved ZAC address and no other address at the same provider', () => {
    expect(ids('write to zenastracuriositas@gmail.com')).not.toContain('email');
    expect(ids('write to zenastracuriositas@gmail.com or to someone.else@gmail.com')).toContain('email');
  });
  it.each(['+880 1712 345678', '017 1234 5678', '(555) 123-4567'])('flags the phone number %s', (n) => {
    expect(ids(`call ${n} today`)).toContain('phone');
  });
  it.each(['Date of birth: 12 May 2010', 'DOB 2010-05-12', 'born on 3 June'])(
    'flags the birth-date reference %s',
    (t) => {
      expect(ids(t)).toContain('birth-date');
    },
  );
  // The owner's decision of 28 December 2026 (ZAC-RR-028) restores one sentence of Charter §5.1 word for word. Only
  // that exact sentence is set aside; the same rule worded differently is still flagged.
  const eligibility =
    'Membership is open to students born on or before the date of 31st December, 2013 and who share a passion for science, media, education, or leadership.';
  it('accepts the approved eligibility sentence exactly as adopted', () => {
    expect(ids(eligibility)).toEqual([]);
    expect(ids(`<p>${eligibility}</p>`, 'charter/index.html')).toEqual([]);
  });
  it('still flags any other wording or date', () => {
    expect(ids('born on or before 31st December, 2013')).toContain('birth-date');
    expect(ids(eligibility.replace('2013', '2012'))).toContain('birth-date');
  });
  it('judges the rest of a line that holds the approved sentence', () => {
    expect(ids(`<p>${eligibility}</p><p>Our editor was born on 3 June.</p>`, 'a.html')).toContain('birth-date');
    expect(ids(`<p>${eligibility}</p><p>Aged 15.</p>`, 'a.html')).toContain('age');
  });
  it.each(['aged 15', 'Age: 14', 'a 15-year-old member', '16 years old'])('flags the age statement "%s"', (t) => {
    expect(ids(t)).toContain('age');
  });
  it('does not mistake ordinary words for ages', () => {
    expect(ids('the stage 2 message 12 image 3 usage 5')).not.toContain('age');
  });
  it.each(['Student ID: 20230012', 'NID 1234567890', 'Membership No. 004512'])(
    'flags the identification number "%s"',
    (t) => {
      expect(ids(t)).toContain('identification-number');
    },
  );
  it('exempts tests and the pattern library from personal-data rules only', () => {
    expect(ids('Date of birth: 12 May 2010', 'tests/unit/x.test.ts')).toEqual([]);
  });
});

describe('telephone numbers, however they are written', () => {
  // All fictional or reserved ranges, split so that no tool reads this file as holding a real one.
  const join = (...parts: string[]) => parts.join('');
  it.each([
    join('+44 20 ', '7946 0958'),
    join('+44 (0)20 ', '7946 0958'),
    join('020 ', '7946 0958'),
    join('(020) ', '7946-0958'),
    join('0161 ', '496 0000'),
    join('07700 ', '900123'),
    join('00 44 20 ', '7946 0958'),
    join('01700', '-000000'),
    join('01700', '.000.000'),
    join('(01700) ', '000000'),
    join('+88 01700 ', '000000'),
    join('+880-1700-', '000000'),
    join('০১৭০০-', '০০০০০০'), // Bengali digits
    join('+44\u00a020\u00a0', '7946\u00a00958'), // non-breaking spaces
    join('020\u2011', '7946\u20110958'), // non-breaking hyphens
    join('<b>020</b> <b>', '7946 0958</b>'),
    join('<a href="tel:', '+442079460958">ring</a>'),
  ])('flags %j', (number) => {
    expect(ids(`Reach us on ${number} today.`)).toContain('phone');
  });

  it.each([
    'on 2026-12-31 and 31-12-2026 and 31/12/2026',
    'ISBN 978-0-306-40615-7 and 0-306-40615-2',
    'ORCID 0000-0002-1825-0097',
    'The speed is 299 792 458 m/s and the constant 6.022 140 76 x 10^23.',
    'a probability of 0.000 000 001',
    'version 10.2.3 and build 20261225.1',
    '<svg viewBox="0 0 1200 630"><path d="M0 0121 4567 8901z"/></svg>',
    'rows 0 1 2 3 4 5 6 7 8 9',
  ])('does not take %j for a phone number', (text) => {
    expect(ids(text)).not.toContain('phone');
  });
});

describe('ages and birth dates', () => {
  it.each([
    'For members ages 15–17.',
    'Open from the age of 14.',
    'Our members are 15 to 17 years old.',
    'A 16-year-old ZAC volunteer wrote it.',
    'We are all under 18.',
    'Under-18s welcome.',
    'The minimum age is 14.',
    'She is 15 years of age.',
    'When we began, our members were under 18.',
    'Our members are under 18.',
    'Our founder turned 16 in May.',
    'Members must be aged **15** or over.',
    'Members must be <em>aged</em> <strong>15</strong> or over.',
    'I am 15.',
  ])('flags the age statement in %j', (text) => {
    expect(ids(text)).toContain('age');
  });

  it.each([
    'The age of the universe is about 13.8 billion years.',
    'It has an age of 4.5 billion.',
    'The Hubble telescope is 36 years old.',
    'Marie Curie was 36 years old when she won the 1903 Nobel Prize.',
    'In the 1600s, people often began university at the age of 14.',
    'Under GDPR, children under the age of 13 need a parent’s consent.',
    'The minimum voting age is 18 in the United Kingdom.',
    'The dial turned 15 degrees.',
    'A 66-million-year-old fossil.',
    'The stage 2 message is on page 3.',
    'A parent’s consent is needed where the member is under 18.',
    'If you are under 18, ask a parent first.',
    'Anyone under 18 needs a guardian’s consent.',
  ])('accepts %j', (text) => {
    expect(ids(text)).not.toContain('age');
  });

  it('reads a sentence that runs over two lines of Markdown as one', () => {
    expect(ids('The Hubble telescope\nis 36 years old.')).not.toContain('age');
    expect(ids('Our newest member\nis 15 years old.')).toContain('age');
    expect(ids('One point.\n\n- Aged 15\n- Keen')).toContain('age');
  });

  it.each(['She was born 3 May 2011.', 'born in 2010', 'his birthday is in May'])('flags %j', (text) => {
    expect(ids(text)).toContain('birth-date');
  });
  it.each(['Newton was born on 4 January 1643.', 'Curie, born in 1867, studied in Paris.'])('accepts %j', (text) => {
    expect(ids(text)).not.toContain('birth-date');
  });
});

describe('addresses and credentials', () => {
  const join = (...parts: string[]) => parts.join('');
  it('judges every e-mail address on a line, not only the first', () => {
    expect(ids(join('a@example.org or ondine', '@', 'pupils.test'))).toContain('email');
  });
  it('sees through a disguised e-mail address', () => {
    expect(ids(join('ondine (at) ', 'pupils (dot) test'))).toContain('email');
  });
  it('flags a residential address', () => {
    expect(ids('Send it to House 12, Road 5, the usual place.')).toContain('personal-address');
  });
  it.each([
    join('Authorization: Bearer ', 'aB3'.repeat(10)),
    join('CLOUDFLARE_API_TOKEN=', 'aB3'.repeat(10)),
    join('export FORM_SECRET="', 'q7'.repeat(12), '"'),
  ])('flags the credential in %s', (line) => {
    expect(scanText(line, { path: 'src/x.ts' }).length).toBeGreaterThan(0);
  });
  it('accepts placeholders in an example environment file', () => {
    for (const ok of ['CMS_AUTH_BASE_URL=', 'API_TOKEN=your-token-here-please', 'CLIENT_SECRET=${CLIENT_SECRET}'])
      expect(scanText(ok, { path: '.env.example' }), ok).toEqual([]);
  });
});

describe('forbidden paths', () => {
  it.each([
    '.env',
    '.env.local',
    'apps/.env.production',
    'oauth-worker/.dev.vars',
    'private-seed/team/a.md',
    'keys/server.pem',
    'mwmbwes_list.pdf',
    'dist/app.js.map',
    '.claude/settings.local.json',
  ])('blocks %s', (p) => {
    expect(checkPath(p).length).toBeGreaterThan(0);
  });
  it.each(['.env.example', 'public/documents/ZAC-Founding-Declaration.pdf', 'src/lib/env.ts', 'content/team/a.md'])(
    'allows %s',
    (p) => {
      expect(checkPath(p)).toEqual([]);
    },
  );
});

describe('isProtectedBranch', () => {
  it('protects the production branch names only', () => {
    expect(['main', 'refs/heads/main', 'master', 'production'].every(isProtectedBranch)).toBe(true);
    expect(['development', 'feature/x', 'maintenance'].some(isProtectedBranch)).toBe(false);
  });
});

describe('rules for the repository itself', () => {
  it('refuses a PDF outside the published folders, and leaves approved ones to the privacy audit', () => {
    for (const p of ['originals/original.pdf', 'docs/scan.PDF']) expect(checkRepository(p)).not.toEqual([]);
    expect(checkRepository('public/documents/paper.pdf')).toEqual([]);
  });
});
