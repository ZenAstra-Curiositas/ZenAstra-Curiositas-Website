# Project status

Updated 30 December 2026.

## What this is

The website of ZenAstra Curiositas (ZAC): a static site (Astro and TypeScript) with its content in `content/`, published with GitHub Pages. ZAC's planned establishment date is 31 December 2026, and it is not legally registered.

## Published pages

Home, About, Team, Initiatives (two proposals, both marked Proposed), Publications, Media, Announcements, Documents (web editions of the Founding Declaration and the Organizational Charter), Governance, Privacy, Contact, search and a 404 page.

## Decisions in force

- Official description and tagline as given in `content/settings/site.yml`.
- Colours: Oxford Blue, white, black and Deep Emerald.
- The original documents are not published. Their web editions are.
- The membership condition in Section 5.1 of the Charter is reproduced word for word.
- Team members are named only with their individual consent. Only the Founder's profile is published.
- Contact is by email only; there is no contact form.
- No custom domain.

The checks in `tests/unit/release-decisions.test.ts` and the privacy audit hold the site to these decisions.

## Deliberately not built

A contact form, a content editor or admin portal, and a custom domain.

## Known limitations

- GitHub Pages does not let a site set HTTP headers. The security policy is a `<meta>` tag, which cannot restrict framing (`frame-ancestors`).
- Search engines ignore `robots.txt` on a project address (one with a path after the host name).
- The privacy audit reads pictures with text recognition, which misses rotated, curved, handwritten, very small or stylised lettering, and cannot recognise faces. A person must still look at every new picture.
- In a copy without the private records, the audit cannot check for names of people who have not consented. It says so when it runs.
- The two initiative descriptions have not had a scientific review.
- The list of six disciplines on the home page is a draft drawn from the project brief; the owner has not confirmed it.
- The checks run on Linux. The commands in the deployment guide have not been tried on Windows or macOS.
- Without the text-recognition tools, `npm run build` warns about pictures it could not read, and some unit tests fail.

## To do

- After 31 December 2026, once the establishment has happened: set `establishment.confirmed: true` in `content/settings/site.yml`, then publish again.
- Arrange a scientific review of the two proposals before developing them.
- Confirm the list of disciplines in `content/foundation/disciplines.yml`.

## How to release

The owner publishes the site. For the first publication follow [GITHUB-DEPLOYMENT-GUIDE.md](GITHUB-DEPLOYMENT-GUIDE.md); for later releases see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
