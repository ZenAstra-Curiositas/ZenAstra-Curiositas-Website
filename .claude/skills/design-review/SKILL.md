---
name: design-review
description: Review the rendered ZAC site against its design standards (four-colour palette, type, spacing, glass, responsiveness, institutional tone) using real screenshots of the built pages. Use after any visible UI change and before calling UI work finished.
argument-hint: '[page paths, e.g. "" "about/" — default: home]'
allowed-tools: Read Grep Glob Bash(npm run *) Bash(node scripts/*)
---

# Design review

Judge the **rendered result**, not the source. A successful build is not a finished design.

## Procedure

1. Make sure `dist/` is current: `npm run build` (never review from source alone). If the build fails, report that and stop: the review is **Blocked**.
2. Capture the real pages at three widths (390 mobile, 820 tablet, 1440 desktop, reduced motion):
   `node scripts/screenshots.mjs --out reports/screenshots $ARGUMENTS`
   (paths are relative to the site root; no argument means the home page).
3. **Open every image with the Read tool** before describing it. Never describe an image you have not viewed.
4. Static checks: `npm run design:lint`; `node scripts/contrast.mjs` for any new colour pair.
5. Review against the checklist, then fix blockers and majors, rebuild, re-capture and re-view.

## Checklist

- **Palette:** only White `#FFFFFF`, Oxford Blue `#002147`, Black `#000000`, Deep Emerald `#005B46` (and transparent tints). No gold, orange, pink or purple; no crowns, laurels-as-awards or invented seals. Emerald is never text on Oxford Blue (2.0:1).
- **Type:** Cormorant Garamond for display, Inter for UI and body, Libre Baskerville for document text. Clear hierarchy, prose line length about 60–75 characters, no orphaned headings, no faux-bold.
- **Space and rhythm:** consistent token-based scale, generous whitespace, aligned grid, consistent section padding at every breakpoint.
- **Glass:** selective (chrome and floating elements), text stays legible over it, solid fallback exists.
- **Components:** the same anatomy for every card, button, badge and chip; every state designed (hover, focus-visible, active, disabled, loading, empty, error).
- **Imagery:** the seal is unaltered (no filter, shadow, recolour or crop); images sharp, correct aspect, meaningful `alt`; nothing that looks like a placeholder.
- **Responsive:** nothing overflows at 320 px; navigation works by touch; targets at least 44 px; long strings and tables wrap.
- **Tone:** understated academic and editorial. Copy never implies registration, accreditation, awards, partnerships or affiliation. The establishment date reads "Planned" until 31 December 2026.
- **Motion:** purposeful and short; fully respects reduced motion.

## Report

One line per finding: `severity — page @ breakpoint — what — fix`. Severities: **blocker** (breaks use or a standing rule), **major**, **minor**, **polish**. Name the screenshots you viewed. End with what is fixed, what remains, and anything **Not run** or **Blocked**.
