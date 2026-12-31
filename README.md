# Ruby LabX — Virtual Separation Laboratory
**Learn. Experiment. Discover.**

Ruby LabX is a browser-based virtual laboratory for seven separation techniques: filtration, decantation, evaporation, distillation, crystallization (recrystallization), liquid–liquid extraction and centrifugation. Learners assemble apparatus, set variables, run a simulation, read measurements and charts, and get a scored practical assessment.

It is a static site: HTML, CSS and plain JavaScript (ES modules). There is no backend, database, account system or paid service. Progress is stored in the visitor's own browser.

> The simulations are simplified, scientifically grounded models. They do **not** replace supervised practical laboratory training.

## What is in it
| Area | What it does |
|---|---|
| Seven modules | Theory, equipment, safety, procedure, variables, an interactive virtual bench, results with Chart.js charts |
| Virtual bench | Pointer-event drag and drop, plus tap-to-place and full keyboard control; assembly rules explain every rejected fitting |
| Assessment | 100-point rubric (equipment 15, assembly 20, procedure 25, variables 15, results 15, safety 10), a 3-question quiz, hints, itemised feedback |
| Practical challenges | Seven goal-based problems with unlabelled positions, distractor equipment and pass/fail criteria |
| Lab notebook | Eight-field notebook, autosave, print, text download, pre-filled from an experiment |
| Progress | Dashboard, history, category averages, score chart, seven Achievements |
| Data | Local only. JSON backup, JSON import (merge or replace, validated), CSV export, printable reports |

## Run it locally
Any static file server works (the app loads JSON with `fetch`, so opening `index.html` by double-click will not work).

```
python -m http.server 8000      # then open http://localhost:8000/
# or
npx serve .
```

**CodeSandbox:** create a sandbox from the **Static** template, delete its sample files, and upload the contents of this folder so that `index.html` is at the top level.

## Deploy it
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). It works on GitHub Pages (including project sites in a sub-folder), Netlify, Cloudflare Pages and Vercel with no build step. Ready-made security and caching headers are in `_headers` and `vercel.json`.

## Test it
```
node tests/science.test.mjs                              # 48 scientific and data-integrity checks, no browser needed
python tests/e2e_smoke.py http://localhost:8000/         # plays all seven challenges end to end
python tests/a11y_audit.py path/to/axe.min.js http://localhost:8000/   # axe-core audit, light, dark and phone
```
Details in [tests/README.md](tests/README.md).

## Browser support
Current versions of Chrome, Edge, Firefox and Safari from 2022 onward. Older browsers see a clear message instead of a broken page. Only Chromium has been tested by the author of this build; please check Firefox and Safari (including on a real phone or tablet) before relying on them.

## Project layout
```
index.html, dashboard.html, modules.html, equipment.html, challenges.html, notebook.html, progress.html, about.html, 404.html
modules/            one page per technique
css/                design tokens, layout, components, laboratory, dashboard, notebook, responsive
js/core/            simulation engine, equipment, interaction (pointer + keyboard), validation, measurements, results
js/simulations/     one model per technique
js/components/      workbench, tray, controls, console, pages
js/features/        assessment, Achievements, notebook, progress, storage, export
js/utils/           calculations (all the science), drawing, accessibility, helpers
js/early.js         pre-paint theme, browser check, error banner (classic script)
data/               modules, equipment, experiments, workbench layouts, assessments, challenges, Achievements, reference data
assets/             equipment SVGs, vendor (Chart.js)
docs/  tests/       documentation and automated checks
```

## Before you publish: three things only you can do
1. **Equipment illustrations are placeholders.** They are original, consistent SVGs made for this project, not sourced from Wikimedia Commons or another library. Replace them with licensed assets and record each one in `ASSET-SOURCES.md`.
2. **Reference data needs checking.** Many physical values are textbook-level and marked `"verified": false`. [docs/DATA-VERIFICATION.md](docs/DATA-VERIFICATION.md) lists every one and what to check it against.
3. **Fonts.** Poppins and Inter load from Google Fonts. For a fully self-contained site, download them and serve them locally (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

Known limitations are listed in [docs/KNOWN-ISSUES.md](docs/KNOWN-ISSUES.md).
