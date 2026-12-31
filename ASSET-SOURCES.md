# Asset sources and licences

## Equipment illustrations — `assets/equipment/*.svg` (status: PLACEHOLDERS)
The 24 files are original, consistent-style SVGs drawn for Ruby LabX as stand-ins. They are **not** taken from Wikimedia Commons or any third party, so they carry no external licence. They share one viewBox (160×160), line weight and palette.

The brief asks for licensed illustrations from a reputable collection. To replace one:
1. Find a scientifically correct SVG (for example on Wikimedia Commons, preferably from one consistent collection) and confirm its licence allows your use.
2. Download it, optimise it without breaking its structure, and save it over the file with the same name (for example `condenser.svg`).
3. Make sure vessels keep an element with `data-part="liquid"` if you want the SVG to remain the visual base for liquids; the canvas layer draws liquids itself and hides that element when present.
4. Record it in the table below.

| File | Source URL | Author | Licence | Date checked | Edits made |
|---|---|---|---|---|---|
| (none yet) | | | | | |

## Third-party code
| File | Source | Version | Licence |
|---|---|---|---|
| `assets/vendor/chart.umd.js` | Chart.js, from the npm package `chart.js` | 4.4.3 | MIT (`assets/vendor/LICENSE-chart.js.md`) |

## Fonts (loaded from Google Fonts at run time unless self-hosted)
| Font | Licence |
|---|---|
| Poppins (headings) | SIL Open Font License 1.1 |
| Inter (body) | SIL Open Font License 1.1 |

## Original work
All other code, text, data, quiz questions and icons (including `favicon.svg`) were written for this project. Scientific values are cited in `docs/DATA-VERIFICATION.md` as *unverified* until you check them.
