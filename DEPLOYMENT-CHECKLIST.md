# Deployment checklist

The short version of [GITHUB-DEPLOYMENT-GUIDE.md](GITHUB-DEPLOYMENT-GUIDE.md). The guide has the commands and explains what to do if a step fails.

**On your computer**

- [ ] Unzip to a folder OneDrive does not synchronise, for example `C:\zac`
- [ ] Git installed; Node.js 22.23.4 or newer installed (`node --version`)
- [ ] In the project folder (the one with `package.json`): `npm ci`
- [ ] `npm run build` passes (optional)

**In the browser**

- [ ] GitHub email address kept private; `noreply` address copied
- [ ] Repository `ZenAstra-Curiositas/ZenAstra-Curiositas-Website-` is public and empty

**On your computer**

- [ ] `git init -b main`, then set `user.name` and `user.email` (the `noreply` address)
- [ ] `git add .` and `git add --chmod=+x .githooks/pre-commit .githooks/commit-msg .githooks/pre-push`
- [ ] `npm run audit:secrets` finds nothing
- [ ] `git commit -m "feat(site): publish the ZenAstra Curiositas website"`
- [ ] `git remote add origin …`, `git push -u origin main`
- [ ] `git switch -c development`, `git push -u origin development`
- [ ] `npm run prepare` (switches on the safety checks)

**In the browser**

- [ ] **Settings**, **Pages**, Source: **GitHub Actions**
- [ ] **Actions**: **CI** is green
- [ ] **Actions**, **Deploy to GitHub Pages**, **Run workflow**, branch `main`
- [ ] **Build the site**, **Publish** and **Check the published website** are all green

**The live site** (<https://zenastra-curiositas.github.io/ZenAstra-Curiositas-Website-/>)

- [ ] Home page shows the seal, colours and fonts
- [ ] Every menu and footer link opens
- [ ] Both documents open; no PDF downloads
- [ ] Contact shows the email address; there is no form
- [ ] A wrong address shows the "Page not found" page
- [ ] Looks right on a phone

**Later**

- [ ] After 31 December 2026, publish again. Once ZAC has actually been established, set `confirmed: true` in `content/settings/site.yml` first.
