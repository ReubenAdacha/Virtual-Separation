# Data verification checklist

Every physical value below was written from general textbook knowledge by the author of this build and **has not been checked against a primary source**. Until you have checked a value, treat results that depend on it as illustrative. Suggested sources: the CRC Handbook of Chemistry and Physics, Perry's Chemical Engineers' Handbook, the NIST Chemistry WebBook, and supplier datasheets (for filter paper).

Values live in `data/reference-data.json` (each block has `"verified": false`) unless a file is named.

| # | Quantity | Value used | Where | Check |
|---|---|---|---|---|
| 1 | Water: density 997 kg/m³ (25 °C), specific heat 4.18 J/g·K, latent heat 2257 kJ/kg, viscosity 0.89 mPa·s | as stated | `water` | standard tables |
| 2 | Quartz sand density | 2650 kg/m³ | `sand_quartz` | density of quartz |
| 3 | Glycerol and glycerol–water: density and viscosity near 20 °C | 50%: 1126 kg/m³, 6.0 mPa·s; 80%: 1209, 62; 100%: 1261, 1410 | `liquids_near_20C`, `glycerol` | glycerol–water viscosity tables |
| 4 | Filter-paper pore sizes | grade 5: 2.5 µm; grade 1: 11 µm; grade 4: 20–25 µm | `filter_paper_pore_um` | Whatman datasheets |
| 5 | Filter flow scale 0.7 mL/s at 11 µm | illustrative | `js/utils/calculations.js` (`Q_REF`) | not a measured value; keep labelled illustrative or calibrate |
| 6 | Sodium chloride: solubility 35.9 g/100 g (20 °C); linear fit 35.7 → 39.1 g/100 g (0–100 °C); saturated brine boils ≈ 108.7 °C | as stated | `sodium_chloride`, `saltSolubility` | CRC solubility and boiling-point-elevation tables |
| 7 | Empirical NaCl boiling-point fit `100 + 0.512·b·(1.85 + 0.15·b)` | tuned to 108.7 °C at saturation | `boilingPointC` | compare with measured elevation across concentrations |
| 8 | Ethanol: boiling point 78.37 °C, density 0.789 g/mL; azeotrope 95.6% by mass at 78.15 °C | as stated | `ethanol_water` | CRC / NIST |
| 9 | Antoine constants (mmHg, °C): ethanol 8.20417 / 1642.89 / 230.300; water 8.07131 / 1730.63 / 233.426 | as stated | `psatEthanol`, `psatWater` | NIST WebBook; check the valid temperature ranges |
| 10 | Van Laar constants ethanol–water | 1.65 / 0.93 (re-fitted near the published 1.68 / 0.92) | `activity` | fit to measured isobaric VLE (DECHEMA or similar). The 14 data points used in the test are recalled textbook values and also need checking |
| 11 | Benzoic acid solubility in water (g/L): 1.7 (0 °C), 2.7 (18), 3.44 (25), 5.51 (40), 21.45 (75), 56.31 (100) | as stated | `benzoic_acid_in_water_g_per_L`, `BA_WATER` | CRC / Merck Index |
| 12 | Benzoic acid solubility in ethanol and hexane | illustrative curves only | `crystallization_model` | replace with measured data or remove those options |
| 13 | Crude sample composition 85% / 5% / 10% | assumption | `crystallization_model` | teaching design choice |
| 14 | Caffeine partition coefficients (DCM 4.6, ethyl acetate 1.6, ether 0.7, hexane 0.02) | illustrative | `extraction.solvents_illustrative`, `js/simulations/extraction.js` | literature logP / partition data; values vary with temperature and pH |
| 15 | Solvent densities (DCM 1.33, ethyl acetate 0.902, ether 0.713, hexane 0.655, ethanol 0.789 g/mL) and vapour pressures at 20 °C (47, 9.7, 59, 16, 5.9 kPa) | as stated | same | CRC |
| 16 | Centrifuge sample sizes and densities (yeast 5 µm / 1110, bacteria 1 µm / 1100, clay 0.5 µm / 2600, silt 20 µm / 2650 kg/m³) and sample concentration 5 g/L | typical | `js/simulations/centrifugation.js` (`SAMPLES`) | microbiology / sedimentation references |
| 17 | Evaporation scale values: burner 400 W at 100%, dish 25 J/K, loss 0.5 W/K, support 100 J/K, mass-transfer coefficient 2×10⁻⁷ g/s·Pa | illustrative | `evaporation_model`, `js/simulations/evaporation.js` | tune for realism or keep labelled illustrative |
| 18 | Distillation scale values: heater 200 W, loss 0.6 W/K, condenser UA 6 W/K, heat capacities 112 and 75.3 J/mol·K, latent heats 38.6 and 40.65 kJ/mol | as stated | `js/simulations/distillation.js` | CRC for the thermodynamic values; the rest are illustrative |
| 19 | Crystallization kinetics (`CRYSTAL` constants) | illustrative | `js/utils/calculations.js` | tuned for trends only |
| 20 | Extraction rate constants, pressure build-up and emulsion rules | illustrative | `js/simulations/extraction.js` | teaching design choices |

**Already tested in code (`tests/science.test.mjs`):** the RCF formula, Stokes' law and the drag-corrected velocity, the extraction recovery equation, mass balance in the crystallization model, and the shape of every curve above. Those tests check that the code is consistent with the values listed; they cannot confirm that the values themselves are right.

When you verify a block, change its `"verified"` flag to `true` in `data/reference-data.json` and note the source next to it.
