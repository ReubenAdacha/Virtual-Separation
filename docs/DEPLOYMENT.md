# Deployment

Ruby LabX is a folder of static files. Publish the **contents of the project folder** (the one that contains `index.html`). There is no build step.

## Pre-flight checklist
- [ ] `node tests/science.test.mjs` passes
- [ ] `python tests/e2e_smoke.py <url>` passes against the deployed (or locally served) site
- [ ] Replaced the placeholder equipment SVGs, or are comfortable shipping them (see `ASSET-SOURCES.md`)
- [ ] Reviewed `docs/DATA-VERIFICATION.md`
- [ ] Opened the site on a real phone and tablet, and in Firefox and Safari
- [ ] Added your own licence file if you want to set terms for others (none is imposed here)

## GitHub Pages
1. Push the folder to a repository.
2. Settings → Pages → deploy from branch, root folder.
3. `.nojekyll` is included so nothing is filtered out.
A project site is served from `https://user.github.io/repo/`. All links are relative, so this works. GitHub Pages cannot set HTTP headers, so the security headers below do not apply there; the site still works.

## Netlify / Cloudflare Pages
Set the publish directory to the project root and leave the build command empty. `_headers` is read automatically and sets the Content-Security-Policy, caching and other headers.

## Vercel
Import the repository, framework preset "Other", no build command, output directory `.`. `vercel.json` carries the same headers.

## The Content-Security-Policy
```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```
The full app, including the lab runs, charts, notebook and file export, was tested under this policy. `'unsafe-inline'` for styles is needed because the equipment SVGs carry their own `<style>` blocks and some bars set widths inline. If you self-host the fonts, remove the two Google entries.

## Self-hosting the fonts (optional, recommended)
1. Download Poppins (500, 600, 700) and Inter (400, 500, 600) as `woff2` from a source that permits it (both are SIL Open Font License).
2. Put them in `assets/fonts/` and add `@font-face` rules (with `font-display: swap`) to `css/typography.css`.
3. Remove the three Google Fonts `<link>` tags from every page and the two Google hosts from the CSP.

## Caching
`_headers` allows short caching for scripts, styles and data (5 minutes, then revalidate) and a week for `assets/`. If you change a file in `assets/`, rename it or purge the cache. HTML is never cached.

## After deploying
- Open `/404.html` or a wrong URL to see the not-found page.
- Run `python tests/e2e_smoke.py https://your-site/` from your computer.
- Run Lighthouse in Chrome DevTools. On the build tested here every page scored 98–99 for performance and 100 for accessibility and SEO.

## Data and privacy
The site stores progress, scores and notebook text in the visitor's browser (`localStorage`, keys starting `rubylabx:`). Nothing is sent anywhere and there are no cookies or analytics. Visitors can erase everything on the My Progress page. Because storage is per browser and per device, remind learners to use **Export** to back up or move their work.
