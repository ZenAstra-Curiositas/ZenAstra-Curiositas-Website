/**
 * Shared secret and private-data rules: ONE source of truth for
 *   - the Claude Code write guard       (.claude/hooks/guard-write.mjs)
 *   - the git pre-commit / pre-push guard (scripts/git-guard.mjs)
 *   - the privacy audit                  (scripts/privacy-audit.mjs)
 * Findings never echo the matched value: it could itself be the secret or the personal data.
 */
import { extname } from 'node:path';
import { clean } from './text.mjs';

export const PROTECTED_BRANCHES = ['main', 'master', 'production', 'prod', 'release', 'gh-pages'];
export const isProtectedBranch = (name) => PROTECTED_BRANCHES.includes(String(name).replace(/^refs\/heads\//, ''));

/** Credentials. Always blocking. */
export const SECRET_PATTERNS = [
  { id: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, message: 'GitHub token' },
  { id: 'github-fine-grained-token', re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/, message: 'GitHub fine-grained token' },
  { id: 'private-key-block', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/, message: 'Private key' },
  { id: 'aws-access-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, message: 'AWS access key id' },
  { id: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/, message: 'Slack token' },
  { id: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/, message: 'Anthropic API key' },
  { id: 'sk-style-key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\b/, message: 'API key (sk- format)' },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/, message: 'Google API key' },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, message: 'JSON Web Token' },
  { id: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*/, message: 'Bearer token' },
  {
    id: 'env-credential',
    re: /^\s*(?:export\s+)?[A-Z][A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY)[A-Z0-9_]*\s*=\s*(?!["']?(?:\$|<|your|example|changeme|change-me|placeholder|xxx|process\.env|env\.))["']?[A-Za-z0-9/+_.-]{12,}/,
    message: 'Credential written as an environment variable',
  },
  {
    id: 'credential-assignment',
    re: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key)["']?\s*[:=]\s*["'](?!(?:your|example|changeme|change-me|placeholder|xxx|<|\$\{|process\.env|env\.))[A-Za-z0-9/+_.-]{16,}["']/i,
    message: 'Hard-coded credential',
  },
];

/** Exact addresses the owner has approved for publication (add here deliberately, never to silence a scan). */
export const ALLOWED_PUBLIC_EMAILS = [
  'zenastracuriositas@gmail.com', // official ZAC contact address, approved by the owner on 28 December 2026
];
const ALLOWED_EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net'];
const isAllowedEmail = (e) => {
  const v = e.toLowerCase();
  return (
    ALLOWED_PUBLIC_EMAILS.map((x) => x.toLowerCase()).includes(v) ||
    ALLOWED_EMAIL_DOMAINS.includes(v.split('@')[1]) ||
    v === 'noreply@anthropic.com' ||
    v.endsWith('@users.noreply.github.com')
  );
};

const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g;
/** "name (at) school (dot) org": an address written so that a simple search misses it. */
const DISGUISED_EMAIL =
  /[A-Za-z0-9._%+-]+\s*[([{]\s*at\s*[)\]}]\s*[A-Za-z0-9-]+(?:\s*[([{]\s*dot\s*[)\]}]\s*[A-Za-z0-9-]+)+/i;

/* Telephone numbers. A run of digits with its usual separators is judged by its shape, so that dates, decimals,
 * catalogue numbers and drawing co-ordinates are not mistaken for one. */
const NUMBER_RUN = /(?<![\p{L}\p{N}]|\p{N}[-./])(?:\+|00)?\(?\d(?:[-. ()]{0,3}\d){6,16}(?![\p{L}\p{N}])/gu;
const DATE_LIKE = /^(?:\d{4}[-./ ]\d{1,2}[-./ ]\d{1,2}|\d{1,2}[-./ ]\d{1,2}[-./ ]\d{4})$/;

function isPhoneNumber(run) {
  const digits = run.replace(/\D/g, '');
  if (DATE_LIKE.test(run.trim())) return false;
  if (run.startsWith('+')) return digits.length >= 8 && digits.length <= 15;
  // "00 44 …" is the other way to write "+44 …".
  if (/^00[-. ()]{0,3}[1-9]/.test(run)) return /[-. ()]/.test(run) && digits.length >= 10 && digits.length <= 17;
  // Bangladesh and United Kingdom mobile numbers, however they are spaced.
  if (/^(?:880|0)1[3-9]\d{8}$/.test(digits) || /^07\d{9}$/.test(digits)) return true;
  // Three, three, four digits, as in North America.
  if (/^\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}$/.test(run)) return true;
  // Other national numbers: a leading zero and an area code, then further digits after a separator.
  return digits.length >= 10 && digits.length <= 11 && /^\(?0[1-9]\d{1,3}\)?[-. ] ?\d{3}/.test(run);
}
const hasPhoneNumber = (text) =>
  /\btel:\s*\+?[\d\s().-]{7,}/i.test(text) || [...text.matchAll(NUMBER_RUN)].some(([run]) => isPhoneNumber(run));

/* Ages and birth dates. Science, history and law mention ages all the time, so wording of that kind counts only when
 * the sentence is not clearly about those things. A sentence that mentions ZAC or its people is always about people. */
const GENERAL_CONTEXT =
  /\b(?:1[0-9]{3}s?|centur(?:y|ies)|historians?|historical|history|universe|galax(?:y|ies)|stars?|planets?|earth|moon|sun|telescope|spacecraft|probe|satellite|fossils?|rocks?|crater|specimen|laws?|legal|legally|legislation|regulation|statute|court|GDPR|COPPA)\b/i;
const ZAC_CONTEXT =
  /\b(?:we|our|us|my|me|members?|membership|team|founders?|co-?founder|president|secretary|treasurer|executives?|committee|volunteers?|applicants?|participants?|presenters?|editors?|join(?:ing|s)?|ZAC|ZenAstra)\b/i;
const PERSON =
  'person|people|student|pupil|child|children|kid|teen|teenager|boy|girl|youth|member|founder|president|secretary|treasurer|officer|executive|director|editor|writer|author|presenter|host|volunteer|participant|applicant|intern|researcher|scientist|developer|designer|journalist|speaker|winner|finalist|contributor|coordinator|organiser|organizer|captain|leader|scholar|learner';
/** After a number, these words show it is not an age. */
const UNIT =
  '(?!\\s*(?:%|percent|minutes?|seconds?|hours?|days?|weeks?|months?|pages?|words?|degrees?|million|billion|thousand|centur|met(?:re|er)s?|km|miles?|kg|times))';
const YEARS_OLD = '\\d{1,2}[- ]?(?:years?|yrs?)[- ]';
const NOT_DECIMAL = '(?![.,]?\\d)';

/** Plainly a statement about somebody. */
const PERSONAL_AGE = [
  new RegExp(`\\baged\\s*:?\\s*\\d{1,2}\\b${NOT_DECIMAL}`, 'i'),
  new RegExp(`\\bage\\s*[:=]\\s*\\d{1,2}\\b${NOT_DECIMAL}`, 'i'),
  /\b\d{1,2}\s*y\/o\b/i,
  new RegExp(`\\b${YEARS_OLD}olds?\\s+(?:[A-Za-z-]+\\s+)?(?:${PERSON})s?\\b`, 'i'),
  new RegExp(`\\b(?:i am|i'm|he is|he's|she is|she's|they are) (?:only |just )?1\\d\\b${NOT_DECIMAL}${UNIT}`, 'i'),
];
/** Wording that also occurs in science, history and law. */
const CONTEXTUAL_AGE = [
  new RegExp(`\\b${YEARS_OLD}(?:olds?|of age)\\b`, 'i'),
  new RegExp(`\\bages?\\s*(?:(?:of|from|between|range:?) )?\\d{1,2}\\b${NOT_DECIMAL}${UNIT}`, 'i'),
  /\b(?:minimum|maximum) age\s*(?:is|of|:)?\s*\d{1,2}\b/i,
  new RegExp(`\\b(?:turns?|turned|turning) (?:1\\d|2[0-5])\\b${NOT_DECIMAL}${UNIT}`, 'i'),
];
/** "Under 18", which safeguarding rules say conditionally: "where the member is under 18". */
const UNDER_AGE = [
  /\bunder[- ]?1\ds\b/i,
  new RegExp(
    `\\b(?:all|members?|team|we are)\\b[^.!?]{0,30}?\\bunder[- ]?(?:the age of )?1\\d\\b${NOT_DECIMAL}${UNIT}`,
    'i',
  ),
];
/** A rule about whoever that may be, rather than a statement about how old somebody is. */
const CONDITIONAL =
  /\b(?:if|whether|unless|anyone|anybody|whoever|where (?:the|a|an))\b[^.!?;,]{0,40}?\bunder[- ]?(?:the age of )?1\d/i;
const BIRTH = /\b(?:date of birth|d\.o\.b\.?|dob|birth ?date)\b/i;
const BIRTH_IN_LIVING_MEMORY =
  /\bborn (?:(?:on|in) )?(?:(?:\d{1,2}(?:st|nd|rd|th)? )?(?:January|February|March|April|May|June|July|August|September|October|November|December),? (?:\d{1,2},? )?)?20\d{2}\b/i;
const CONTEXTUAL_BIRTH = /\b(?:birthday|born on)\b/i;

/* Bangla, as OCR and uploads may bring it: an age, "under N years" and a date of birth. Names written in Bangla
 * script are not matched: profiles hold names in Latin letters. */
const bn = (source) => new RegExp(source.normalize('NFKC'), 'u');
const DIGIT = '[0-9০-৯]';
/** After a number, these show a span of time or a quantity, as in the age of a star, and not of a person. */
const NOT_A_PERSON = '(?![.,]?[0-9০-৯])(?!\\s*(?:কোটি|লক্ষ|লাখ|হাজার|বিলিয়ন|মিলিয়ন|দিন|মাস))';
const BANGLA_AGE = [
  bn(`বয়স\\s*[:ঃ\\-–]?\\s*${DIGIT}{1,2}${NOT_A_PERSON}`),
  bn(`(?<!${DIGIT})${DIGIT}{1,2}\\s*বছর(?:ের)?\\s*বয়স`),
  bn(`(?<!${DIGIT})${DIGIT}{1,2}\\s*বছরের\\s*(?:নিচে|কম\\s*বয়স)`),
];
const BANGLA_BIRTH = bn(`জন্ম\\s*(?:তারিখ|দিন|সাল)\\s*[:ঃ\\-–]?\\s*${DIGIT}`);

const sentences = (text) => text.split(/(?<=[.!?।])\s+/);
const aboutPeople = (sentence) => ZAC_CONTEXT.test(sentence) || !GENERAL_CONTEXT.test(sentence);
const statesAnAge = (text) =>
  sentences(text).some((s) => {
    const matches = (rules) => rules.some((re) => re.test(s));
    if (matches(PERSONAL_AGE) || matches(BANGLA_AGE)) return true;
    return aboutPeople(s) && (matches(CONTEXTUAL_AGE) || (matches(UNDER_AGE) && !CONDITIONAL.test(s)));
  });
const statesABirthDate = (text) =>
  sentences(text).some(
    (s) =>
      BIRTH.test(s) ||
      BIRTH_IN_LIVING_MEMORY.test(s) ||
      BANGLA_BIRTH.test(s) ||
      (CONTEXTUAL_BIRTH.test(s) && aboutPeople(s)),
  );

/**
 * Personal data about people (members may be young). "review" findings need the owner's explicit
 * approval (e.g. an approved public contact address); "block" findings are never acceptable.
 */
export const PII_PATTERNS = [
  {
    id: 'email',
    severity: 'review',
    // The cheap tests first: both searches are slow on very long runs of letters.
    find: (text) =>
      (/[([{]\s*at\s*[)\]}]/i.test(text) && DISGUISED_EMAIL.test(text)) ||
      (text.includes('@') && [...text.matchAll(EMAIL)].some(([e]) => !isAllowedEmail(e))),
    message: 'Email address (publish only if the owner approved it as a public address)',
  },
  { id: 'phone', severity: 'block', find: hasPhoneNumber, message: 'Phone number' },
  { id: 'birth-date', severity: 'block', find: statesABirthDate, message: 'Birth date reference' },
  { id: 'age', severity: 'block', find: statesAnAge, message: 'Age of an individual' },
  {
    id: 'identification-number',
    severity: 'block',
    re: /\b(?:national\s*id|nid|student\s*id|roll\s*(?:no|number)|membership\s*(?:no|number|id)|member\s*id|passport(?:\s*(?:no|number))?|birth\s*certificate(?:\s*(?:no|number))?|id\s*(?:no|number))\b[^\n\r]{0,24}?\d{4,}/i,
    message: 'Identification number',
  },
  {
    id: 'personal-address',
    severity: 'block',
    re: /\b(?:home|residential|permanent|present|mailing)\s+address\b|\b(?:house|flat|apartment|holding)\s*(?:no\.?\s*)?#?\s*\d+[A-Za-z]?\s*,?\s*(?:road|lane|street|block)\s*(?:no\.?\s*)?#?\s*\d+/i,
    message: 'Personal address',
  },
];

/** Reviewed exceptions: a line must match, so an exception never silences a whole file. There are none. */
export const ALLOWLIST = [];
/**
 * Statements the owner has approved for publication. Only these exact words are set aside before the personal-data
 * rules read a line, so anything else on the same line (a minified page is one long line) is still judged.
 * Every entry needs a review-register decision.
 */
export const APPROVED_STATEMENTS = [
  // ZAC-RR-028: the eligibility condition of Charter §5.1, restored word for word on 28 December 2026.
  'Membership is open to students born on or before the date of 31st December, 2013 and who share a passion for science, media, education, or leadership.',
];
const withoutApproved = (text) => APPROVED_STATEMENTS.reduce((t, s) => t.replaceAll(s, ''), text);
/** Paths that must never be committed or published. */
export const FORBIDDEN_PATHS = [
  { id: 'env-file', re: /(^|\/)\.env(?:\.(?!example$)[^/]+)?$/, message: 'Environment file (secrets)' },
  { id: 'dev-vars', re: /(^|\/)\.dev\.vars(?:\.[^/]+)?$/, message: 'Cloudflare local secrets file' },
  { id: 'private-seed', re: /(^|\/)private-seed(?:\/|$)/, message: 'Private member drafts: never commit' },
  { id: 'key-material', re: /\.(?:pem|key|p12|pfx|jks|keystore)$/i, message: 'Key or certificate file' },
  { id: 'ssh-key', re: /(^|\/)id_(?:rsa|dsa|ecdsa|ed25519)$/, message: 'SSH private key' },
  { id: 'npmrc', re: /(^|\/)\.npmrc$/, message: '.npmrc can hold registry tokens' },
  { id: 'netrc', re: /(^|\/)\.netrc$/, message: '.netrc holds credentials' },
  {
    id: 'member-list',
    re: /(^|\/)[^/]*(?:member|mwmbwes)[^/]*list[^/]*\.(?:pdf|docx?|xlsx?|csv|txt)$/i,
    message: 'Membership list',
  },
  { id: 'database-file', re: /\.(?:sqlite3?|db|sql|dump)$/i, message: 'Database file' },
  { id: 'source-map', re: /\.map$/i, message: 'Source map (never shipped publicly)' },
  { id: 'claude-local', re: /(^|\/)\.claude\/settings\.local\.json$/, message: 'Personal Claude Code settings' },
];

export function checkPath(p) {
  const n = String(p).replace(/\\/g, '/');
  return FORBIDDEN_PATHS.filter((f) => f.re.test(n)).map((f) => ({
    id: f.id,
    severity: 'block',
    message: f.message,
    line: 0,
  }));
}

const TEXT_EXT = new Set([
  '.md',
  '.mdx',
  '.txt',
  '.yml',
  '.yaml',
  '.json',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.astro',
  '.css',
  '.html',
  '.xml',
  '.svg',
  '.toml',
  '.sh',
  '.csv',
  '.webmanifest',
]);
export const isTextFile = (p) =>
  TEXT_EXT.has(extname(p).toLowerCase()) ||
  /(^|\/)\.(gitignore|gitattributes|nvmrc|editorconfig|prettierrc|prettierignore)$/.test(p);

/** Files that legitimately contain the patterns themselves, or are never published: personal-data rules are not applied. */
const PII_EXEMPT = [
  /^tests\//,
  /^scripts\/lib\/patterns\.mjs$/,
  /^\.claude\//,
  /^\.githooks\//,
  /^private-seed\//,
  /(^|\/)package-lock\.json$/,
];
/** Files never scanned at all (generated bundles). */
export const SCAN_EXCLUDED = [
  /(^|\/)node_modules\//,
  /^dist\//,
  /^\.astro\//,
  /^public\/admin\/decap\//,
  /(^|\/)package-lock\.json$/,
];

/** Long lines are read in overlapping pieces, so that nothing is skipped for being long. */
const PIECE = 4000;
const OVERLAP = 200;
function pieces(unit) {
  if (unit.text.length <= PIECE) return [unit];
  const out = [];
  for (let start = 0; start < unit.text.length; start += PIECE - OVERLAP)
    out.push({ text: unit.text.slice(start, start + PIECE), line: unit.line });
  return out;
}

/** Embedded binary data is not text (the privacy audit decodes and checks embedded pictures separately). */
const DATA_URI = /data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g;
/** Drawing data in SVG attributes is co-ordinates, not text. */
const GEOMETRY = /\s(?:d|points|viewBox|transform|gradientTransform|stroke-dasharray)="[^"]*"/g;
const MARKUP = /<\/?[a-zA-Z][^<>]*>|\*\*|__|~~|`|\*/g;

/**
 * The units to judge: single lines, except in Markdown and plain-text prose, where a sentence may run over several
 * lines and is read as one paragraph. Returns [{ text, line }].
 */
function units(text, path) {
  const lines = String(text).split(/\r?\n/);
  if (!/\.(mdx?|txt)$/i.test(path)) return lines.map((line, i) => ({ text: line, line: i + 1 }));
  const out = [];
  let open = null;
  let frontMatter = lines[0] === '---';
  lines.forEach((line, i) => {
    const alone = frontMatter || !line.trim() || /^\s*(?:[-*+]\s|\d{1,9}[.)]\s|#{1,6}\s|\||<)/.test(line);
    if (frontMatter && i > 0 && line === '---') frontMatter = false;
    if (!alone && open) open.text += ` ${line}`;
    else {
      const unit = { text: line, line: i + 1 };
      out.push(unit);
      open = alone && !/^\s*(?:[-*+]\s|\d{1,9}[.)]\s)/.test(line) ? null : unit;
    }
  });
  return out;
}

/**
 * Scan text. Returns [{ id, severity, message, line }]: never the matched value.
 * `path` decides whether personal-data rules apply (secrets are checked everywhere). `only` limits the rules to
 * 'secrets' or to 'personal' data.
 */
export function scanText(text, { path = '', only } = {}) {
  const norm = String(path).replace(/\\/g, '/');
  if (SCAN_EXCLUDED.some((r) => r.test(norm))) return [];
  const exempt = PII_EXEMPT.some((r) => r.test(norm));
  const patterns = [
    ...(only === 'personal' ? [] : SECRET_PATTERNS),
    ...(exempt || only === 'secrets' ? [] : PII_PATTERNS),
  ];
  const findings = [];
  const seen = new Set();
  for (const unit of units(text, norm).flatMap(pieces)) {
    const written = clean(unit.text.replace(DATA_URI, '').replace(GEOMETRY, ''));
    const read = written.replace(MARKUP, ''); // "aged <b>15</b>" and "aged **15**" say "aged 15"
    const forms = read === written ? [written] : [written, read];
    for (const p of patterns) {
      const personal = PII_PATTERNS.includes(p);
      const judged = personal ? forms.map(withoutApproved) : forms;
      if (!judged.some((form) => (p.find ? p.find(form) : p.re.test(form)))) continue;
      if (ALLOWLIST.some((a) => a.id === p.id && a.line.test(read)) || seen.has(`${p.id}:${unit.line}`)) continue;
      seen.add(`${p.id}:${unit.line}`);
      findings.push({ id: p.id, severity: p.severity ?? 'block', message: p.message, line: unit.line });
    }
  }
  return findings;
}

/** Documents are published as web pages; an approved PDF may only live where the privacy audit checks it. */
const STRAY_PDF = /^(?!(?:public|content|src)\/).*\.pdf$/i;

/** The rules for the repository itself, on top of checkPath (they do not apply to the built site). */
export function checkRepository(path, text) {
  const stray = STRAY_PDF.test(path)
    ? [{ id: 'stray-pdf', message: 'PDF outside the published folders: keep original documents off the repository' }]
    : [];
  return text == null ? stray : [...stray, ...checkTeamRecord(path, text)];
}

/**
 * A team record names a person, and the repository is public: a record may be committed only when consent and
 * verification are all recorded. Drafts belong in private-seed/team/.
 */
export function checkTeamRecord(path, text) {
  if (!/^content\/team\/[^/]+\.mdx?$/i.test(path)) return [];
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text))?.[1] ?? '';
  const flags = ['published', 'consentConfirmed', 'nameVerified', 'positionVerified'];
  if (flags.every((flag) => new RegExp(`^${flag}:[ \\t]*true[ \\t]*$`, 'm').test(header))) return [];
  return [{ id: 'unapproved-record', line: 1, message: 'team record without recorded consent and verification' }];
}
