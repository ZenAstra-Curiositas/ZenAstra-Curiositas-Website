---
name: accessibility-audit
description: Audit ZAC pages for WCAG 2.2 AA on the built site with axe-core and Lighthouse, plus keyboard, focus, zoom, reduced-motion and contrast checks at three viewports. Use after UI changes and at closeout.
argument-hint: "[page paths — default: every page listed in the e2e smoke test]"
allowed-tools: Read Grep Glob Bash(npm run *) Bash(node scripts/*) Bash(npx playwright test*)
---

# Accessibility audit

Automated tools find roughly a third of real problems. Run them, then check the rest by hand and say which is which.

## Procedure

1. `npm run build`. If it fails the audit is **Blocked**.
2. **Automated:** `npm run test:a11y` (axe-core, desktop 1440 / tablet 820 / mobile Pixel 7; zero violations is the bar) and `npm run lighthouse` (minimums: performance 90, accessibility 95, best practices 95, SEO 95). Read the failing rule, the element and the fix: do not merely rerun.
3. **Keyboard** (write or extend a Playwright spec tagged `@a11y`): Tab order follows reading order; the skip link is first and works; every control is reachable and operable; focus is always visible (`:focus-visible`); the search dialog traps focus, closes with Escape and returns focus to its trigger; the mobile menu opens, closes with Escape and does not trap keyboard users.
4. **Contrast:** `node scripts/contrast.mjs` for every text and UI colour pair, including hover, focus, disabled, placeholder and text over glass or images. Targets: 4.5:1 text, 3:1 large text and UI components.
5. **Reflow and zoom:** no horizontal scroll at 320 px width; usable at 200 % text zoom; nothing clipped.
6. **Preferences:** emulate `prefers-reduced-motion: reduce` and `prefers-reduced-transparency: reduce`: no essential motion, solid fallbacks present.
7. **Structure:** one `<h1>`; heading order; landmarks (`header`, `nav`, `main`, `footer`); `lang` on `<html>`; unique, descriptive `<title>`; link text meaningful out of context; form controls labelled, errors announced; images have `alt` (empty only if decorative); video has controls and a text alternative; touch targets at least 44 px.
8. **Judgement items:** alt text quality, reading order and link purpose need eyes: open the screenshots (`node scripts/screenshots.mjs`) with the Read tool.

## Report

`severity — page @ viewport — WCAG criterion — issue — fix`. Severities: **blocker** (user cannot complete a task), **major**, **minor**. Say which findings were automated and which manual, list every **Not run** and **Blocked** item, and do not claim conformance: say "no failures found by the checks run".
