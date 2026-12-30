/**
 * The page security policy (Content-Security-Policy) judged directive by directive against what this site needs:
 * its own files, the two click-to-play video players and the contact form service. Anything wider is reported.
 */
const SELF = ["'self'", "'none'"];
const HASH = /^'sha(?:256|384|512)-[A-Za-z0-9+/_-]+={0,2}'$/;
const FORM_SERVICE = 'https://formspree.io';
const PLAYERS = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com'];

const ALLOWED = {
  'default-src': SELF,
  'script-src': [...SELF, HASH],
  'script-src-elem': [...SELF, HASH],
  'script-src-attr': ["'none'"],
  'style-src': [...SELF, "'unsafe-inline'", HASH],
  'style-src-elem': [...SELF, "'unsafe-inline'", HASH],
  'style-src-attr': [...SELF, "'unsafe-inline'", HASH],
  'img-src': [...SELF, 'data:'],
  'font-src': SELF,
  'media-src': SELF,
  'worker-src': SELF,
  'manifest-src': SELF,
  'connect-src': [...SELF, FORM_SERVICE],
  'frame-src': [...SELF, ...PLAYERS],
  'child-src': [...SELF, ...PLAYERS],
  'object-src': SELF,
  'base-uri': SELF,
  'form-action': [...SELF, FORM_SERVICE],
  'frame-ancestors': SELF,
  'upgrade-insecure-requests': [],
  'block-all-mixed-content': [],
};
/** Without these, something stays unrestricted: "default-src" does not cover the other two. */
const REQUIRED = ['default-src', 'base-uri', 'form-action'];

/** Short reasons why `policy` is weaker than required; empty when it is not. */
export function policyProblems(policy) {
  const directives = new Map();
  for (const part of String(policy).split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    // A browser obeys the first of two directives with the same name.
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), values);
  }
  const allows = (rules, value) =>
    rules.some((rule) => (rule instanceof RegExp ? rule.test(value) : rule === value.toLowerCase()));
  const problems = REQUIRED.filter((name) => !directives.has(name)).map((name) => `no ${name} rule`);
  for (const [name, values] of directives)
    if (!values.every((value) => allows(ALLOWED[name] ?? SELF, value)))
      problems.push(`${name} allows more than the site needs`);
  return problems;
}
