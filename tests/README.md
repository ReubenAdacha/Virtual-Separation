# Tests

| File | What it checks | Needs |
|---|---|---|
| `science.test.mjs` | 48 checks: RCF, Stokes, drag-corrected settling, boiling-point elevation, vapour pressure, ethanol–water equilibrium against 14 textbook points, benzoic acid solubility and crystallization mass balance, extraction recovery, filtration functions, and the integrity of every JSON data file (equipment, layouts, quizzes, challenges) | Node 18+ |
| `e2e_smoke.py` | Plays all seven practical challenges in a real browser, answers the quizzes, checks each is passed, then checks the progress page (7/7, seven Achievements), the JSON export and the dashboard | Python, Playwright + Chromium |
| `a11y_audit.py` | axe-core audit (WCAG 2.0–2.2 A/AA plus best practice) of every page in light, dark and phone layouts | Python, Playwright + Chromium, `axe.min.js` |

```
node tests/science.test.mjs

pip install playwright && playwright install chromium
python -m http.server 8000 &            # serve the project
python tests/e2e_smoke.py http://localhost:8000/

npm pack axe-core && tar xzf axe-core-*.tgz
python tests/a11y_audit.py package/axe.min.js http://localhost:8000/
```
Each script exits with a non-zero status on failure, so they can run in CI.

The tests use the real pages and real controls (clicks, keyboard, taps) and read simulation state through `document.querySelector('#workbench').__sim.getState()`.

## Not covered
Firefox and Safari, real touch devices, screen readers, and visual (pixel) regression.
