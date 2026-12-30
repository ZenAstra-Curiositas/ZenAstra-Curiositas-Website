# Development guide

How to work on the ZAC website, which tools exist, what protects the repository, and how each piece was verified. Standing rules for contributors (human or AI) are in [`CLAUDE.md`](../CLAUDE.md); the current state is in [`PROJECT_STATUS.md`](../PROJECT_STATUS.md).

## Setup

- Node 22 (`.nvmrc`) and npm 10. Run `npm ci` for a clean install, or `npm install`: either way the `prepare` script activates the Git hooks (`core.hooksPath=.githooks`). Check with `git config core.hooksPath`.
- `npm run dev` starts the site, `npm run build` produces `dist/`, `npm run preview` serves it with Astro. `npm run serve:dist` serves `dist/` the way GitHub Pages does (base path, trailing-slash redirects, `404.html`).
- `.env.example` documents the few non-secret build variables (`SITE_URL`, `BASE_PATH`, `ZAC_NOW`). Never commit a real `.env`.
- The privacy audit reads pictures and PDF pages: install `poppler-utils`, `tesseract-ocr` and `tesseract-ocr-ben`. Without them a build warns about what it could not read, and a release fails.

## Toolchain

Every dependency is exact-pinned and justified; `npm audit` must report nothing. Two packages under `overrides` (`css-what`, `domutils`) replace versions with published advisories, and `playwright-core` is held at the same version as `@playwright/test`. `sharp` draws the icons from the seal at build time.

| Tool                                           | Purpose                                                   | Command                                          |
| ---------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------ |
| Vitest 5                                       | unit and integration tests (`tests/unit`)                 | `npm test`                                       |
| Playwright 1.63 (`@playwright/test`)           | end-to-end tests on the built site at three viewports     | `npm run test:e2e`                               |
| axe-core (`@axe-core/playwright`)              | automated accessibility checks, tagged `@a11y`            | `npm run test:a11y`                              |
| Lighthouse 13                                  | performance, accessibility, best practice and SEO budgets | `npm run lighthouse`                             |
| ESLint 10 + typescript-eslint + eslint-plugin-astro + jsx-a11y | code quality, unsafe-pattern bans, accessibility lint | `npm run lint`                       |
| Prettier 3 + prettier-plugin-astro             | formatting                                                | `npm run format:check`, `npm run format`         |
| `@astrojs/check` + TypeScript 5.9              | types and Astro diagnostics (the Astro language support available without an editor plugin) | `npm run check` |
| `scripts/design-lint.mjs`, `scripts/contrast.mjs` | palette, fonts, motion, focus and contrast rules       | `npm run design:lint`, `node scripts/contrast.mjs` |
| `scripts/screenshots.mjs`                      | full-page screenshots of the built site for visual review | `npm run screenshots`                            |
| `scripts/release-check.mjs`                    | the release gate: PASS / FAIL / NOT RUN, never deploys    | `npm run release:check`                          |
| TypeScript compiler                            | type check of all TypeScript                              | `npx tsc --noEmit`                               |

**Playwright is pinned to the browser build preinstalled in the cloud workspace** (`@playwright/test` 1.63.0, Chromium 158). A different version cannot find that browser there. Dependabot is told not to propose minor or major bumps; update it by hand together with the environment. Lighthouse uses `CHROME_PATH` when set, otherwise it looks for an installed Chrome.

Editor support: `.vscode/extensions.json` recommends the Astro, ESLint, Prettier and EditorConfig extensions. Claude Code's code-intelligence plugins do not run in cloud sessions and there is no official Astro language server plugin, so type checking is delivered by `npm run check`. On a local terminal you may add `npm i -g typescript-language-server typescript` and `/plugin install typescript-lsp@claude-plugins-official`.

## What protects the repository

1. **Git hooks** (`.githooks/`, logic in `scripts/git-guard.mjs`, patterns in `scripts/lib/patterns.mjs`):
   - `pre-commit` scans staged content for secrets and personal data, refuses forbidden files even when force-added (`.env`, `private-seed/`, keys, member lists, source maps, any PDF outside the published folders), refuses team records without recorded consent, and refuses commits on protected branches;
   - `commit-msg` requires `type(scope): subject`;
   - `pre-push` refuses pushes and deletions on protected branches and rescans the outgoing commits.
   The scanner never prints a matched value. It also checks documentation: describe sensitive categories generically (for example "personal data") instead of quoting examples.
2. **Claude Code settings and hooks** (`.claude/`): permission rules (deny reads of secrets and `private-seed/`, deny force-pushes, pushes to protected branches, merges and publishing; ask before pushing, installing dependencies, GitHub CLI and Cloudflare actions), a Bash guard, a write guard that applies the same patterns as the Git hooks, a formatter and YAML validator that runs after every edit, and a session orientation message. The decision logic is `.claude/hooks/lib/guard.mjs`, covered by `tests/unit/claude-hooks.test.ts`.
   *These hooks are a safety net, not a security boundary.* The real boundaries are the deny rules, the Git hooks and branch protection on GitHub.
3. **GitHub Actions** (`.github/workflows/`): `ci.yml` verifies pull requests and `development`; `deploy.yml` is manual by default (`workflow_dispatch` from `main`; automatic deployment only if the owner sets the repository variable `ZAC_AUTO_DEPLOY=true`), and after deploying it checks the published site in a browser. Every action is pinned to a commit hash. **Dependabot** proposes updates into `development`, grouped, never auto-merged.
4. **Owner-only overrides** exist as environment variables for emergencies (`ZAC_ALLOW_PROTECTED_COMMIT`, `ZAC_ALLOW_PROTECTED_PUSH`). Claude never sets them.

## Claude Code skills

`/design-review`, `/security-audit`, `/accessibility-audit`, `/release-check` live in `.claude/skills/`. Each states its procedure and requires reports in the vocabulary Passed / Failed / Not run / Blocked.

## Private records

`private-seed/` is never committed. On the computer that holds it, it contains draft team profiles (`team/`), the review register (`register/`) and the list of original documents to keep unchanged (`originals.json`). The audit reads these when they are present. In a fresh clone they are absent: the audit says so, and every other rule still applies. A team profile is added to `content/team/` only when the person has consented and their name and position are confirmed.

## Releasing and publishing

1. Work on `development`. Run `npm run release:check` (builds at the root path and as GitHub Pages serves the site, and runs every test). It never pushes or deploys.
2. Push `development`: the CI workflow repeats the checks on GitHub.
3. The owner merges into `main`.
4. Publish: repository **Actions** tab, **Deploy to GitHub Pages**, **Run workflow**, branch `main`. The workflow checks, builds, deploys and then tests the published site.

One-time repository setting: **Settings, Pages, Build and deployment, Source: GitHub Actions**. The site address and base path are read from that setting at build time. The base path is the repository name, and its capital letters matter.

After 31 December 2026, once ZAC has been established, set `establishment.confirmed: true` in `content/settings/site.yml` and publish again.

## Git conventions

- Branch from `development` as `feature/<topic>` or `fix/<topic>`. `main` is production and is changed only by a pull request that the owner opens and merges.
- Conventional Commits: `type(scope): subject` (types: `feat fix docs style refactor test chore build ci perf content security revert wip`), imperative, at most 72 characters; body explains why.
- Do not use `--no-verify`, force-push, reset hard, or clean without the owner's explicit authorisation.

## Verification workflow

1. Small change: run the focused check (`npx vitest run <file>`, `npx eslint <file>`).
2. Before committing: `npm run lint && npm run format:check && npm run check && npm test`.
3. Visible change: `npm run build`, `npm run screenshots`, then **look at the images**; run `npm run test:a11y`.
4. Release candidate: `npm run release:check`, then update `PROJECT_STATUS.md`.

## Troubleshooting

- **A commit is blocked.** Read the reason: it names the rule and the file and line, never the value. Fix the content (or reword documentation) rather than bypassing.
- **`git config core.hooksPath` prints nothing.** Run `npm install` (or `node scripts/setup-git-hooks.mjs`).
- **Playwright cannot find a browser.** The installed `@playwright/test` version does not match the preinstalled browser build: reinstall the pinned version with `npm ci`.
- **Lighthouse cannot start Chrome.** Set `CHROME_PATH` to a Chrome or Chromium binary; in containers it needs `--no-sandbox`, which the runner passes.
- **YAML error in `content/`.** Quote any value that contains `: `. The post-edit hook and `astro check` both report it.

## Limits of verification

The Claude Code hooks are tested by simulated events and unit tests. The settings file is valid JSON and every hook path exists, but it has not been validated against its published schema. See `PROJECT_STATUS.md` for limits that affect the website.
