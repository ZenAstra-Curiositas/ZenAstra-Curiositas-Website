# GitHub deployment guide

From the ZIP file to the live website, step by step. You do not need Claude or any other AI tool for any of it.

There are two places to work, and each step says which one:

- **[Computer]**: PowerShell on Windows, or Terminal on macOS and Linux.
- **[GitHub]**: the GitHub website in your browser.

Two rules before you start:

- **Never type a password or access token into a file, a command or a chat.** Sign in only on GitHub's own page.
- **Everything you push becomes public, including the history.** Removing a file later does not remove it from the history.

## The values you will use

| | |
| --- | --- |
| GitHub organisation | `ZenAstra-Curiositas` |
| Repository | `ZenAstra-Curiositas-Website-` (the capital letters and the final hyphen are part of the name) |
| Visibility | Public (free GitHub Pages needs a public repository) |
| Website address after publishing | `https://zenastra-curiositas.github.io/ZenAstra-Curiositas-Website-/` |
| Publishing method | GitHub Pages, source "GitHub Actions", started by you |
| Custom domain | None |

## Step 1. Unpack the ZIP [Computer]

- **Windows:** right-click the ZIP, choose **Extract All**, enter `C:\zac` as the destination and choose **Extract**. Avoid folders that OneDrive synchronises (often Desktop and Documents).
- **macOS:** double-click the ZIP and move the result to a folder such as `zac` in your home folder. In Finder, press **Cmd + Shift + .** to see folders whose names start with a dot.
- **Linux:** `unzip ZenAstra-Curiositas-Website-Final-Source.zip -d ~/zac`

The **project folder** is `ZenAstra-Curiositas-Website`, the one that contains `package.json`.

Optional: check that the download is intact by comparing the result with the line for the ZIP in `SHA256SUMS.txt`. Run this in the folder that holds the ZIP (capital or small letters do not matter).

```powershell
Get-FileHash .\ZenAstra-Curiositas-Website-Final-Source.zip -Algorithm SHA256
```

On macOS use `shasum -a 256`, on Linux `sha256sum`, followed by the file name.

## Step 2. Install Git and Node.js 22 [Computer]

**Git**

- Windows: download the installer from <https://git-scm.com/install/windows> and keep the default options. They include Git Credential Manager, which handles the GitHub sign-in. (Alternative: `winget install --id Git.Git -e --source winget`.)
- macOS: `xcode-select --install`
- Linux (Debian or Ubuntu): `sudo apt install git`

**Node.js**

Go to <https://nodejs.org/en/download>, choose version **22 (LTS)** and your system, then install it (the `.msi` file on Windows, the `.pkg` file on macOS). The project needs **22.23.4 or newer**.

Close every terminal window, open a new one and check:

```
git --version
node --version
npm --version
```

`node --version` must show `v22.23.4` or higher.

If Windows says that running scripts is disabled when you use `npm`, run this once, answer **Y**, and try again:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## Step 3. Open the project and install [Computer]

Windows PowerShell:

```powershell
cd C:\zac\ZenAstra-Curiositas-Website
dir package.json
npm ci
```

macOS or Linux:

```bash
cd ~/zac/ZenAstra-Curiositas-Website
npm ci
```

`npm ci` installs exactly the versions listed in `package-lock.json`. It needs an internet connection. A notice about a newer version of npm can be ignored.

## Step 4. Preview and build [Computer]

Recommended, though GitHub repeats all of it for you.

```
npm run dev
```

Open <http://localhost:4321/> in your browser. Press **Ctrl + C** in the terminal to stop.

```
npm run build
```

It has worked when one of the last lines says `privacy-audit: 0 errors` and `passed`.

These warnings are expected:

- The "articles" and "videos" collections do not exist or are empty. There are none yet.
- On a computer without the text-recognition tools (usual on Windows), one warning says that text inside pictures was not read. GitHub installs the tools and runs the full check.

**`npm test` needs those tools.** Without them about 25 tests fail, so skip it on Windows; GitHub runs every test. To run the tests yourself, first install the tools: `sudo apt install poppler-utils tesseract-ocr tesseract-ocr-ben` (Linux) or `brew install poppler tesseract tesseract-lang` (macOS).

## Step 5. Check the repository name and base path [Computer]

**If you use the repository named above, change nothing.** While it publishes, GitHub tells the build the website's address and base path.

To preview the site exactly as GitHub will serve it, under the repository name (optional):

```powershell
$env:SITE_URL = "https://zenastra-curiositas.github.io"
$env:BASE_PATH = "/ZenAstra-Curiositas-Website-"
npm run build
node scripts/serve-dist.mjs --base /ZenAstra-Curiositas-Website-/
```

Open <http://127.0.0.1:4173/ZenAstra-Curiositas-Website-/>, press **Ctrl + C** when done, then clear the two settings:

```powershell
Remove-Item Env:SITE_URL, Env:BASE_PATH
```

macOS or Linux:

```bash
SITE_URL=https://zenastra-curiositas.github.io BASE_PATH=/ZenAstra-Curiositas-Website- npm run build
node scripts/serve-dist.mjs --base /ZenAstra-Curiositas-Website-/
```

**Only if you choose a different organisation or repository name:** edit the three lines `SITE_URL`, `BASE_PATH` and `E2E_BASE_PATH` near the top of `.github/workflows/ci.yml`, and the two default values near the top of `scripts/release-check.mjs`. `SITE_URL` is `https://<owner in small letters>.github.io`; `BASE_PATH` is `/<repository name>` with exactly the same capital letters.

## Step 6. Prepare GitHub [GitHub]

1. **Keep your email address private.** Click your profile picture, then **Settings**, **Emails**. Tick **Keep my email address private** and **Block command line pushes that expose my email**. Copy the address shown there that ends in `@users.noreply.github.com`.
2. **Open the repository:** <https://github.com/ZenAstra-Curiositas/ZenAstra-Curiositas-Website->. On 29 December 2026 it existed, public and empty (an empty repository shows a "Quick setup" page). Use it.
   If it is not there, create it: **+**, **New repository**, owner **ZenAstra-Curiositas**, the exact name, **Public**. Do **not** add a README, `.gitignore` or licence. Choose **Create repository**.
3. You need to be an owner or administrator of the repository, because you will change its settings.

## Step 7. Make the first commit [Computer]

In the project folder. Replace the name and email address with yours; both become public.

```
git init -b main
git config user.name "Your Name"
git config user.email "12345678+yourname@users.noreply.github.com"
git add .
git add --chmod=+x .githooks/pre-commit .githooks/commit-msg .githooks/pre-push
npm run audit:secrets
git commit -m "feat(site): publish the ZenAstra Curiositas website"
```

`npm run audit:secrets` must end with `no secrets or private data found`. If it lists a problem, fix it before you commit.

Do not run `npm ci` or `npm install` between `git init` and the end of Step 8. They switch on safety checks that refuse commits to `main`.

## Step 8. Send it to GitHub [Computer]

```
git remote add origin https://github.com/ZenAstra-Curiositas/ZenAstra-Curiositas-Website-.git
git push -u origin main
git switch -c development
git push -u origin development
npm run prepare
```

- On Windows, the first push opens a GitHub sign-in window. Sign in there.
- On macOS or Linux, if the terminal asks for a password, press **Ctrl + C**. GitHub does not accept your account password there. Install GitHub CLI (<https://cli.github.com>), run `gh auth login`, choose HTTPS and sign in with the web browser, then push again.

`main` is the live version and `development` is where you make changes. `npm run prepare` switches on checks that stop accidental commits to `main` and block secrets.

## Step 9. Switch on GitHub Pages [GitHub]

In the repository: **Settings**, then **Pages** (left side, under "Code and automation"). Under **Build and deployment**, set **Source** to **GitHub Actions**. Leave **Custom domain** empty.

Do this before Step 10.

## Step 10. Check, then publish [GitHub]

1. Open the **Actions** tab.
   - **CI** is running for `development`. Wait until it is green. It checks the code, tests, build, browsers, accessibility and speed.
   - **Deploy to GitHub Pages** for `main` shows as **Skipped**. That is normal: it publishes only when you ask.
2. In the left list choose **Deploy to GitHub Pages**, then **Run workflow**, branch **main**, then the green **Run workflow** button.
3. Open the run. It has three jobs: **Build the site**, **Publish** and **Check the published website**. When all three are green, the site is live.
4. The address is shown on the **Publish** job, and under **Settings**, **Pages**.

The workflow files are in `.github/workflows/` if you want to read them: `ci.yml` only checks, `deploy.yml` publishes.

## Step 11. Check the live website

Open the address on a computer and on a phone.

- [ ] The home page shows the seal, the colours and the fonts (not plain unstyled text).
- [ ] The menu opens Home, About, Initiatives, Publications, Media, Our Team, Documents and Contact.
- [ ] The links at the foot of the page open the Declaration, the Charter, Governance, Announcements and the Privacy Notice.
- [ ] Under Documents, both documents open, **Read the web edition** shows the full text, and there is no PDF download. In the Charter, Section 5.1 shows the membership condition.
- [ ] Contact shows `zenastracuriositas@gmail.com` as a link, and there is no form.
- [ ] Search finds "quantum".
- [ ] A wrong address (add `nothing-here/` to the end) shows the "page not found" page, and its links work.
- [ ] On the phone, the menu opens and closes and nothing scrolls sideways.

## Updating the website later

1. [Computer] Start from the development version:

   ```
   git switch development
   git pull
   ```

2. [Computer] Edit the files in `content/`:

   | To change | Edit |
   | --- | --- |
   | Announcements | `content/announcements/` |
   | Articles and videos | `content/articles/`, `content/videos/` |
   | Initiatives | `content/initiatives/` |
   | Page text | `content/pages/` |
   | Name, menu, footer, contact address | `content/settings/` |
   | Team profiles | `content/team/`, only with that person's consent |

   A new announcement is a file such as `content/announcements/our-first-news.md`:

   ```
   ---
   title: A short, clear title
   date: 2027-01-15
   status: published
   summary: One sentence shown in lists.
   ---
   The text of the announcement.
   ```

   The fields for other kinds of content are listed in `src/lib/schemas.ts`. The build stops and names the file if something is wrong.

3. [Computer] Preview with `npm run dev`, then save and send:

   ```
   git add .
   git commit -m "content: add an announcement"
   git push
   ```

   A commit message starts with a word such as `content:`, `fix:`, `docs:` or `feat:`.

4. [GitHub] Wait for **CI** to pass. Open **Pull requests**, **New pull request**, base `main`, compare `development`, **Create pull request**. When the checks are green, **Merge**.
5. [GitHub] **Actions**, **Deploy to GitHub Pages**, **Run workflow**, branch `main`.

Optional: to publish automatically after every merge, add a repository variable named `ZAC_AUTO_DEPLOY` with the value `true` (**Settings**, **Secrets and variables**, **Actions**, **Variables**). Without it, publishing stays manual.

GitHub's update service (Dependabot) may open pull requests into `development` to update software. They are optional. Merge one only when its checks are green.

## Around 31 December 2026

The wording about ZAC's establishment is fixed at the moment you publish, so publish again after the date.

| When you publish | What the site says |
| --- | --- |
| Before 31 December 2026 | Planned establishment: 31 December 2026 |
| On or after that date, not yet confirmed | Founding date: 31 December 2026 |
| After you confirm it | Established 31 December 2026 |

**Only once ZAC has actually been established,** set `confirmed: true` under `establishment` in `content/settings/site.yml`, then publish as described above. At the same time, update the text of `content/announcements/planned-establishment.md`.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `git`, `node` or `npm` "is not recognized" | Close the terminal and open a new one. If it stays, install the program again (Step 2). |
| `"main" is the production branch` during the first commit | The safety checks were switched on early. Run `git config --unset core.hooksPath`, commit and push, then run `npm run prepare`. |
| Push refused: `GH007` or "private email address" | Use your `noreply` address (Step 6), then `git config user.email "..."`, `git commit --amend --reset-author --no-edit` and push again. |
| Push refused: `rejected` and "fetch first" | The GitHub repository is not empty. **Do not force the push.** Look at it in the browser. If it holds only files GitHub added when it was created, delete the repository and create it again, empty. Otherwise, find out who added the files. |
| Push refused: `403` or "Permission denied" | You are signed in as an account without access. On Windows open **Credential Manager**, **Windows Credentials**, remove `git:https://github.com`, and push again. |
| Push mentions "OAuth App access restrictions" | An organisation owner approves Git Credential Manager (or GitHub CLI) under the organisation's **Settings**, **Third-party Access**, **OAuth app policy**. |
| Push mentions the `workflow` scope | macOS or Linux: `gh auth refresh -s workflow`. Windows: remove the saved sign-in as above and push again. |
| Nothing runs under **Actions** | In the organisation's or repository's **Settings**, **Actions**, **General**, allow actions made by GitHub. The workflows use no others. |
| No **Run workflow** button | `main` must be the default branch (**Settings**, **General**), and you need write access. |
| "Get Pages site failed" | Do Step 9, then run the workflow again. |
| "Branch main is not allowed to deploy to github-pages" | **Settings**, **Environments**, **github-pages**, and allow the branch `main`. |
| "Dependency audit" fails | A new security warning was published for a package. It also stops publishing. On `development` run `npm audit fix`, then `npm ci`, commit `package.json` and `package-lock.json` as `fix(deps): apply security updates`, and push. Do not use `--force`. |
| The privacy check fails | The message names the file and the kind of problem. Remove the data; do not switch the check off. |
| Only the **Lighthouse** (speed) step fails, by a few points | Speed measurements vary. Choose **Re-run failed jobs**. Publishing does not run this step. |
| "Check the published website" fails | Wait a few minutes, then **Re-run failed jobs**. If it fails again, open its log: it names the page. |
| The address shows "404" | Check the capital letters and the final hyphen. **Settings**, **Pages** must say the site is live; the first time can take a few minutes. |

## What must never be added

Member lists, identification numbers, dates of birth or ages, private phone numbers, email or home addresses, the original Declaration and Charter files, the name of anyone who has not agreed to be named, and any password or key.

## Good to know

- `CLAUDE.md` and `.claude/` are optional helpers for an AI coding tool. Nothing in publishing uses them. Leave them in place, because one test checks them.
- `npm run release:check` runs every check in one go. It is meant for macOS or Linux with the text-recognition tools and Google Chrome installed. It never pushes or publishes.
- More detail for developers is in `docs/DEVELOPMENT.md`.
