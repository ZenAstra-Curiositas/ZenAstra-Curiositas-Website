# ZenAstra Curiositas (ZAC) — website project guide

Read this file, then `PROJECT_STATUS.md` (current state, decisions in force and known limitations), at the start of every session. Do not assume that earlier work was verified: check it.

## 0. Session protocol

- **Start:** read `PROJECT_STATUS.md`; run `git status`, `git log --oneline -5`, `git config core.hooksPath` (must print `.githooks`; otherwise run `npm install`); run `npm test` and `npm run check` before relying on the state.
- **During:** finish meaningful units properly. Quality over speed. Do not rewrite working code without a technical reason. Leave the tree in a clean, documented state.
- **End (closeout):** run the checks that apply (`/release-check`), look at the rendered result, update `PROJECT_STATUS.md` if the state, decisions or limitations changed (it is public: no personal data, nothing private), commit.
- **Reporting vocabulary:** _Passed / Failed / Not run / Blocked_. Never call a check passed unless it was executed and its output was read. A tool that merely launched has not passed. A successful build is not a finished design.

## 1. What ZAC is — and must never be misrepresented as

- ZenAstra Curiositas is an **independent, student-led international science media and education initiative**.
  - Tagline: "A Place for Curiosity, Passions, and Dreams Without Boundaries."
  - Descriptor: "An Independent Student-Led International Science Media and Education Initiative."
  - Hero: "Curiosity Beyond Boundaries." / "Exploring Knowledge. Inspiring Discovery. Advancing Understanding." Buttons: "Explore ZAC", "Discover Our Publications".
- **Planned establishment: 31 December 2026.** Show "Planned" until that day, never as already happened (`src/lib/institution.ts`; tests override "today" with `ZAC_NOW=YYYY-MM-DD`).
- ZAC is **not legally registered**. Never invent registration, accreditation, awards, publications, partnerships, affiliations or endorsements, and never imply any link with Nobel, Oxford, Cambridge or any institution.
- Internal proposals (Cerebrum, Quantum Entanglement) are **Proposed** only: no proposal downloads, no member names taken from proposals.
- Raise conflicting, unclear or unverified facts with the owner; never silently resolve them. The review register is private (`private-seed/register/`, never committed).

## 2. Design standards

Royal-academic, Nobel-editorial, Oxford–Cambridge restraint, Apple-level minimalism with selective liquid glass. A serious institution, not a startup template: no excessive gradients, no decorative gold, no gratuitous animation.

- **Exactly four colours:** White `#FFFFFF`, Oxford Blue `#002147`, Black `#000000`, Deep Emerald `#005B46` (transparent tints of these are fine). No gold, orange, pink, purple, crowns or invented awards. `npm run design:lint` enforces it.
- **Contrast:** emerald text on Oxford Blue **fails** (2.0:1): never use it. Check pairs with `node scripts/contrast.mjs`. Small emerald/blue text on white needs near-full opacity.
- **Type:** Cormorant Garamond (display), Inter (UI and body), Libre Baskerville (long-form document text); self-hosted through `@fontsource`. No other fonts.
- **Glass:** `backdrop-filter: blur(22px) saturate(160%)`, selectively (header, dialogs, floating cards). It must degrade under `@supports not (backdrop-filter)`, `prefers-reduced-transparency` and `prefers-reduced-motion`.
- **Seal:** use `src/assets/brand/zac-seal.png` unaltered: no filters, shadows, recolouring, cropping or distortion.
- Use tokens from `src/styles/tokens.css`; no ad-hoc hex values, spacing or font stacks in components.
- Always look at the rendered page (`npm run screenshots`, then view the images) before calling UI work finished.

## 3. Architecture and coding conventions

- Astro 7, `output: 'static'`, `trailingSlash: 'always'`, TypeScript strict, deployed to GitHub Pages. It must work under a sub-path: build URLs with `src/lib/url.ts` (`withBase`), never a hard-coded leading `/`.
- Content is Markdown/YAML in `content/`, validated by the Zod schemas in `src/lib/schemas.ts`; loaders in `src/content.config.ts`, `src/lib/content.ts`, `src/lib/data.ts`. Quote YAML values that contain `: `.
- One sanitised Markdown pipeline (`src/lib/markdown.ts`): no raw HTML. `set:html` is permitted only in the reviewed files listed in `eslint.config.js`.
- Files shared between the site and Node scripts (`src/lib/schemas.ts`, `video.ts`, …) use erasable TypeScript syntax only.
- Client scripts (`src/scripts/*.ts`): progressive enhancement; no `innerHTML`, `eval` or inline handlers; the page must remain usable without JavaScript wherever possible.
- Styles live in `src/styles/` (tokens → base → glass → layout → components → prose → forms). Components: one responsibility, typed `Props`, semantic HTML.
- **Dependencies:** none without a written technical justification; exact version pins; `npm audit` must stay at 0. Do not add MCP servers or plugins without demonstrable value. Playwright is pinned to the preinstalled browser build: do not bump it casually.
- Respect the decisions recorded in `PROJECT_STATUS.md`; do not repeat completed work.

## 4. Privacy and data protection (highest priority)

Members may be young people. Never publish, commit or log member identification numbers, ages, private contact details, personal addresses, private e-mail addresses or any other sensitive personal data: not in HTML, JavaScript, JSON, Markdown, metadata, search indexes, sitemaps, public endpoints, source maps or the repository. The full category list and detection patterns are in `.claude/skills/security-audit/SKILL.md` and `scripts/lib/patterns.mjs`.

- **Team profiles** are unpublished by default. A profile is public only when `published`, `consentConfirmed`, `nameVerified` and `positionVerified` are all `true` (`isPublicProfile`). Names, photos, bios and positions need verified consent first.
- `private-seed/` (git-ignored) holds private drafts. Do not read, copy, quote or commit it unless the owner asks.
- Never expose tokens in browser JavaScript; no hard-coded passwords; a localStorage check is not authentication; never call a decorative login "secure".
- `.env*`, `.dev.vars`, keys and tokens: never read, print or commit. Secrets live in GitHub Actions or Cloudflare secrets; document the variable _names_ only.
- The guards block forbidden files and patterns, even in documentation. Reword generic mentions (for example "personal data") instead of bypassing. The `ZAC_ALLOW_*` override variables belong to the owner: never set them.

## 5. Accessibility and responsive requirements

WCAG 2.2 AA minimum, verified rather than assumed.

- Landmarks, one `<h1>` per page, ordered headings, a working skip link, visible `:focus-visible` outlines, complete keyboard operation, ARIA only where native semantics fall short.
- Touch targets at least 44×44 CSS px; text scales to 200 %; no horizontal scrolling at 320 px.
- Honour `prefers-reduced-motion` and `prefers-reduced-transparency`; nothing that moves without a way to stop it.
- Images: meaningful `alt` (or empty when decorative), explicit dimensions, lazy loading below the fold. Video: privacy-enhanced embed that loads only after interaction.
- Inspect desktop (1440), tablet (820) and mobile (412) in a real browser.

## 6. Testing and verification

| Purpose                     | Command                                                    |
| --------------------------- | ---------------------------------------------------------- |
| Unit / integration          | `npm test`                                                 |
| Types and Astro diagnostics | `npm run check`                                            |
| Lint / formatting           | `npm run lint` / `npm run format:check`                    |
| Design rules                | `npm run design:lint`                                      |
| Production build            | `npm run build` (includes validation and the privacy audit) |
| Browser tests               | `npm run test:e2e`, `npm run test:a11y`                    |
| Performance / a11y scores   | `npm run lighthouse` (minimums: 90 / 95 / 95 / 95)         |
| Screenshots                 | `npm run screenshots`                                      |
| Secrets and personal data   | `npm run audit:secrets`, `npm run audit:privacy`           |
| Dependencies                | `npm run audit:deps`                                       |
| Full gate                   | `npm run release:check`                                    |

Use real built pages for browser checks (`npm run serve:dist` emulates GitHub Pages). Playwright specs use relative paths so they work under any base path.

## 7. Git and branching

- Work on `development` (or `feature/*`, `fix/*` branched from it). **Never** commit to, push to or merge into `main`, `master`, `production`, `prod`, `release` or `gh-pages`. Never force-push, rewrite published history, delete remote branches or use `--no-verify`.
- **Conventional Commits:** `type(scope): subject`, imperative, at most 72 characters. Types: `feat fix docs style refactor test chore build ci perf content security revert wip`. Add the trailer lines the session instructs (Co-Authored-By and Claude-Session).
- Hooks in `.githooks/` are enabled by `npm install` (the `prepare` script sets `core.hooksPath`). Verify with `git config core.hooksPath`.
- **Pushing and deploying need the owner's approval.** Say a push or deployment succeeded only after GitHub confirms it.
- **Deployment is manual:** `deploy.yml` publishes only from `main`, on `workflow_dispatch` (or on every push once the owner sets the repository variable `ZAC_AUTO_DEPLOY=true`).
- Do not perform destructive Git operations (`reset --hard`, `clean`, branch deletion, history rewriting) without the owner's explicit authorisation.

## 8. Claude Code setup in this repository

- `.claude/settings.json`: permission rules and hooks. `.claude/hooks/`: command guard, write guard, formatter/validator, session orientation (decision logic in `lib/guard.mjs`, tested in `tests/unit/claude-hooks.test.ts`). The hooks are a safety net, not a security boundary; the real boundaries are the deny rules, the Git hooks and GitHub branch protection.
- Skills (slash commands): `/design-review`, `/security-audit`, `/accessibility-audit`, `/release-check`.
- Settings are read from the session's primary working directory: start sessions in the repository root.
- More detail: `docs/DEVELOPMENT.md`.
