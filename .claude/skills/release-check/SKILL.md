---
name: release-check
description: Run the ZAC release gate (secrets scan, dependency audit, ESLint, Prettier, types, unit tests, design lint, content validation, production build, privacy audit of dist, e2e, accessibility, Lighthouse) and report PASS / FAIL / NOT RUN honestly. Use at session closeout and before any release candidate. It never deploys, pushes or merges.
argument-hint: "[--fast | --skip=e2e,lighthouse]"
allowed-tools: Read Bash(npm run *) Bash(node scripts/*) Bash(npx playwright test*) Bash(git status*) Bash(git log*) Bash(git diff*) Bash(git rev-parse*)
---

# Release check

1. `npm run release:check -- $ARGUMENTS` — runs every check and writes `reports/release-check.md`. Exit code: **0** all executed checks passed and none skipped; **1** a check failed; **3** passed but incomplete (some checks did not run).
2. **Read the report.** For each FAIL find the root cause and fix it; never weaken a check, add an ignore or edit a threshold to get a pass. For each NOT RUN say why (missing script, skipped, environment). A NOT RUN is never a pass.
3. Combine with `/security-audit` and `/accessibility-audit`, and with `/design-review` for any visibly changed UI. Look at the rendered pages: a green build is not a finished design.
4. **Quality gates.** Do **not** declare the session fully validated if: the production build fails; a new critical defect is unresolved; a privacy or security finding is open or ignored; a significant visual regression has not been examined; or results are unknown but presented as successful. Document each unresolved problem with severity, impact and recommended resolution.
5. **Git integrity.** `git status` clean (or list what is uncommitted and why); record the latest commit hashes; report remote synchronisation only as confirmed by the remote (`git ls-remote`, or the push result). Never claim a push that did not happen. The gate never pushes, merges or deploys: those are the owner's decisions.
6. **Handover.** If the published state, a decision or a limitation changed, update `PROJECT_STATUS.md`. The file is public: no personal data, nothing private. Put commands, results and commit hashes in your report instead.

## Report

Lead with the verdict (all passed / failed / incomplete), then a table of `check — PASS | FAIL | NOT RUN | BLOCKED — detail`, then the open defects, then the next step.
