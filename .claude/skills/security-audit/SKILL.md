---
name: security-audit
description: Audit the ZAC repository and built site for secrets, personal data of members, unsafe code patterns, vulnerable dependencies and weak authentication design. Use before any release, after dependency, CMS or auth changes, and at every session closeout.
argument-hint: "[scope: repo | dist | deps | auth | all (default)]"
allowed-tools: Read Grep Glob Bash(npm run *) Bash(node scripts/*) Bash(git status*) Bash(git log*) Bash(git diff*) Bash(git ls-files*) Bash(git grep*) Bash(git check-ignore*)
---

# Security and privacy audit

Members may be young people, so a leak is the worst possible failure: report it, stop, and never repeat the sensitive value in chat, commits, logs or reports (give file and line only).

## Protected categories (never public, never committed)

Member identification numbers; birth dates and dates of birth; ages of individuals; private phone numbers; personal, home or mailing addresses; private e-mail addresses; membership lists; photographs of members without verified consent; names, positions or biographies of members without verified consent; anything from `private-seed/`; tokens, keys, passwords. Patterns: `scripts/lib/patterns.mjs` (single source of truth for the Git hooks, the Claude hooks and the privacy audit).

## Procedure (scope `all`)

1. **Repository.** `git status`; `git ls-files private-seed` must print nothing; `git check-ignore -q private-seed` must succeed. Run `npm run audit:secrets` (tracked tree) and `node scripts/git-guard.mjs scan-history` (every commit that a push would publish). Also `git grep -n -I -e "set:html" -e "innerHTML" -- src` and review each hit.
2. **Dependencies.** `npm run audit:deps`. List every advisory with severity and fix path; never silence one. Check that any new dependency has a recorded justification and an exact version pin.
3. **Built output.** After `npm run build`: `node scripts/privacy-audit.mjs --dist` (if the script exists) and manual greps of `dist/` for e-mail addresses, phone-like numbers, `private-seed`, `.map` files, `sourceMappingURL`. Review every JSON, XML and text endpoint (search index, sitemap, feeds, `robots.txt`): public data only. With no profile passing `isPublicProfile` there must be no personal data on the team page.
4. **Code and configuration.** `set:html` only in reviewed files (see `eslint.config.js`); no `innerHTML`, `eval`, `document.write`; external links use `rel="noopener noreferrer"`; the Content-Security-Policy meta tag and its hash match the page; third-party embeds (video) load only after interaction from privacy-enhanced hosts; forms post only to the configured Formspree endpoint; no secret in any env example or workflow file.
5. **Authentication and CMS** (when present). No token, client secret or password in browser JavaScript or the repository; OAuth worker validates `state`, restricts the allowed origin, never logs tokens, keeps secrets only as Worker secrets; no localStorage-only password check; no decorative login described as secure; Decap login goes through the worker; the admin dashboard reads only what the signed-in editor may read.
6. **Original documents.** No copy of the original Declaration or Charter PDF may be tracked or published (`scripts/approved-documents.json`).

## Report

A table: `severity (critical/high/medium/low/info) — location (file:line) — finding — impact — recommended resolution`. List each check as **Passed / Failed / Not run / Blocked** with the exact command. If a finding is a leak, do not commit anything further until the owner has been told.
