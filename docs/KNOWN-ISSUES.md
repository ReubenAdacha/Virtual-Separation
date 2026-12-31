# Known issues and limitations

## Needs your action
- **Placeholder equipment SVGs.** All 24 are original drawings made for this project. The brief asks for licensed illustrations from a reputable source; these have not been sourced. Replace files in `assets/equipment/` (keep the file names) and record each in `ASSET-SOURCES.md`. Interactivity hooks (`data-part="liquid"`, the grouped structure) are used by the code: a replacement should keep an element with `data-part="liquid"` for beakers, cylinders and similar vessels, or the canvas drawing already covers the liquid (it hides that element if present).
- **Unverified scientific data.** See `docs/DATA-VERIFICATION.md`.
- **Fonts load from Google Fonts** unless you self-host them.

## Testing coverage
- Automated tests ran in **Chromium only**. Firefox and Safari are untested.
- Touch was tested with emulated touch events, not on real devices. No screen-reader testing was done (axe-core found no violations, but that does not prove a good screen-reader experience).
- Lighthouse numbers come from a local run with simulated throttling.

## Interaction
- Touch users **tap** an item in the tray and then tap its position; dragging from the tray is mouse and stylus only, so the tray can scroll. Placed items can be dragged by touch.
- On phones the workspace is wider than the screen and scrolls sideways.
- Printing uses the browser's print dialog. Print layout was tested for content, not on paper.

## Science (simplified models)
Each page lists its model's assumptions and limits. In brief:
- **Filtration:** flow scale is illustrative; the mixture is assumed well mixed; fine silt clogs the paper almost completely by design.
- **Decantation:** hindered-settling and resuspension rules are approximations; Stokes' law is replaced by a drag-corrected speed above Reynolds number 1.
- **Evaporation:** burner power, support heat storage and heat-loss values are illustrative.
- **Distillation:** one theoretical stage; the model places the ethanol–water azeotrope at about 91 mol% (96.5% by mass), a little above the real 89.4 mol% (95.6%).
- **Crystallization:** nucleation and growth constants are illustrative, so crystal sizes show trends, not exact values; ethanol and hexane solubility curves are rough teaching stand-ins.
- **Extraction:** partition coefficients and vapour pressures are approximate; ethyl acetate's small solubility in water is ignored.
- **Centrifugation:** no diffusion or hindered settling, which matters below about 1 µm.

## Other
- Scores, Achievements and notebook entries live in one browser on one device. There is no sync and no account.
- The assessment point weights are the author's judgement, not a published rubric. They are easy to change in `js/features/assessment.js` and the simulations' fault lists.
- Language is British English with a mix of "-ise" and "-ize" in module names, following the original brief.
