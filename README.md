# ZenAstra Curiositas

An Independent Student-Led International Science Media and Education Initiative.

This repository is the source of the ZenAstra Curiositas website. It is a static site: no server, database or account is needed to run it.

## Publishing it

**First time:** follow the [GitHub deployment guide](GITHUB-DEPLOYMENT-GUIDE.md), or the shorter [checklist](DEPLOYMENT-CHECKLIST.md).

## Stack

- [Astro](https://astro.build) 7 and TypeScript; content in Markdown and YAML under `content/`
- Self-hosted fonts; no tracking, cookies or third-party scripts
- Vitest, Playwright, axe and Lighthouse for testing
- GitHub Actions for checks and for publishing to GitHub Pages

## Prerequisites

- Node.js 22.23.4 or newer (Node 22 is what is tested), with npm
- Git
- For `npm test` and the full privacy audit: `poppler` and `tesseract` with English and Bengali

## Commands

```
npm ci              # install the exact locked versions
npm run dev         # local site at http://localhost:4321/
npm run build       # content check, build, link check and privacy audit into dist/
npm test            # unit and integration tests
npm run test:e2e    # browser tests (after a build; needs: npx playwright install chromium)
npm run lint
npm run check       # types and Astro diagnostics
```

## Folders

| Folder | What is in it |
| --- | --- |
| `content/` | Everything the site says: pages, settings, documents, news, team |
| `src/` | Layouts, components, styles and page code |
| `public/` | Files copied to the site as they are |
| `scripts/` | Build, validation, privacy and release checks |
| `tests/` | Unit, integration and browser tests |
| `.github/workflows/` | The checking and publishing workflows |
| `docs/` | Developer guide |

## Before you add anything

**This repository is public, and so is its whole history.** Never commit member lists, identification numbers, dates of birth, private contact details, original documents, or the name of anyone who has not consented to be named. The Git hooks and checks block much of this, but not all of it.

## Read more

- [Developer guide](docs/DEVELOPMENT.md): tools, checks, releasing and deployment
- [Project status](PROJECT_STATUS.md): what is published, decisions in force and known limitations
