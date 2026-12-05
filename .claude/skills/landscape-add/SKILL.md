---
name: landscape-add
description: Add astronomy software projects to AstroLandscape — one repo/URL, or a batch from the seeding shortlist. Classifies into the taxonomy, writes the bilingual data/projects/<slug>.yaml, or records a rejection / taxonomy gap. Use when the user says /landscape-add, "add <project>", "curate next batch", or asks to grow the landscape.
---

# /landscape-add

Arguments: a repo URL or candidate key (`github:owner/repo`) for one project, or `batch [n]` (default 30) to work through the shortlist.

The helper `npm run curate -- <cmd>` handles the mechanical parts, and you make the judgement calls. Run all commands from the repo root.

## Prerequisites

`scripts/out/shortlist.json` must exist. If it doesn't, run `npm run seed` first (needs a `gh` login or `GITHUB_TOKEN`). A URL that isn't a candidate yet needs to be added to `scripts/seed/manual.yaml` and then reseeded.

## Per-project loop

1. `npm run curate -- draft <key|url>` writes `data/projects/<slug>.yaml` with metadata filled in and `__TODO__` placeholders, then prints the GitHub stats, the taxonomy ids and the README. For non-GitHub projects, read the homepage instead.
2. **Decide whether it belongs**. Include it if it is a reusable tool, library, application, or service that people other than its authors use for astronomy work. Otherwise delete the draft and record the reason:
   `npm run curate -- reject <key> <reason> [note]`
   Reasons: `not-astronomy` (general-purpose: lapack, deal.II, a hiking app), `paper-code` (one-paper analysis scripts), `tutorial` (courses, example notebooks, datasets without tooling), `superseded` (name the successor in the note), `unmaintained`, `duplicate`, `other`.
   **Young projects are welcome.** Age, star count and a low health score are not reasons to reject; the health score already shows maturity. A project only months old (seiza: started 2026-07, Rust) is in once it shows use beyond its author: outside contributors or issue reporters, published releases with downloads (PyPI, crates.io, conda), or shipped apps. Only reject a young project as `other` ("revisit later") when it has none of these, e.g. created weeks ago with a single author and no release (AVRIL).
   General-purpose libraries stay out even when astronomers use them heavily (numpy, lapack, jax, dask). The landscape maps astronomy software. **Exception:** a library whose algorithm is general but which came out of the astronomy community and whose users are mostly astronomers (emcee, dynesty, healpy) is in. Evidence: an astronomy paper or ASCL entry, astronomy-first docs and examples.
3. **Classify** into exactly one `category`/`subcategory` from `data/categories.yaml`, choosing by the project's *primary* job:
   - Libraries organized around a data type (FITS, WCS) → `core`. Frameworks spanning many domains (Astropy) and a discipline's core framework (SunPy for solar physics, sbpy for small bodies) → `core/frameworks` ("General & Domain Frameworks"). The discipline itself is not a branch of the tree.
   - Observation planning (visibility, airmass, constraints, sky charts for target selection, as in astroplan) → `observatory/planning`. `scheduling-automation` is for software that actually *runs* the observatory.
   - Astronomy-specific ML frameworks, parameter regression and general ML toolkits (astroNN, AstroML) → `ai-ml/toolkits`. Task-specific models stay in `classification-detection` or `restoration`.
   - Non-thermal radiation and SED models (agnpy, jetset) → `simulation/radiative-transfer`. A package whose headline is fitting those models to data (naima: MCMC spectral fitting) → `inference/fitting`.
   - Time scales, frames, precession, and SOFA/ERFA-type code → `ephemeris/reference-systems`, not `core`.
   - Radio interferometric imaging and calibration (CASA, WSClean, casacore) → `reduction/interferometry`.
   - Event-list based X-ray/γ-ray analysis (event filtering, responses/IRFs, forward-folded spectral fitting: HEASoft, CIAO, gammapy, Fermitools, Sherpa) → `reduction/high-energy`.
   - Gravitational-wave software (searches, data handling, and GW-specific parameter estimation such as Bilby; also PyCBC, GWpy, LALSuite) → `reduction/gravitational-waves`. General samplers stay in `inference/sampling`.
   - Pulsar searching, folding and timing (PRESTO, PINT, TEMPO2, PSRCHIVE) → `reduction/pulsars`. General light-curve tools stay in `inference/time-series`.
   - HEALPix, MOC, sky regions/polygons and spherical-harmonic transforms on the sky → `core/wcs` ("WCS & Sky Geometry").
   - Nuclear reaction networks, atomic/molecular databases, opacities and equations of state (pynucastro, ChiantiPy) → `simulation/microphysics`.
   - Exposure-time and observation-feasibility calculators (PandExo) → `observatory/planning`, not image simulation.
   - Synthetic photometry (synphot) counts as `reduction/photometry`.
   - N-body: cosmological and large-scale-structure codes → `simulation/n-body-cosmology` ("N-body & Large-scale Structure"). That includes LSS statistics and galaxy–halo modeling (Corrfunc, halotools).
   - Synthetic images and instrument simulation (PSFs, detectors, survey images: GalSim, WebbPSF, ImSim, SkyMaker) → `simulation/image-simulation`.
   - Exoplanet transit and RV modeling packages (PyTransit, exoplanet, batman, juliet) → `inference/fitting`.
   - Galaxy morphology and surface-brightness measurement (statmorph, GALFIT-like tools) → `reduction/photometry`. Collisional or few-body integrators (REBOUND) and galactic-dynamics toolkits (galpy, gala) → `simulation/orbital-dynamics`, which is named "Orbital & Galactic Dynamics". GR toolkits and spacetime ray tracing (EinsteinPy, ipole) → `simulation/relativity`.
   - An app that both controls hardware and stacks images goes where its users would look first. Usually that's `observatory/acquisition-suites`.
   - `observatory/acquisition-suites` vs `scheduling-automation`: judge by the *headline use case*, not the feature list. If it is built around unattended multi-night scheduling and observatory integration (dome, weather, roof, safety), as Voyager, RTS2 and professional schedulers are, it is `scheduling-automation`. If it is an imaging app that one operator runs, even with sequences and automation features (N.I.N.A., SGP, APT), it is `acquisition-suites`.
   - If no subcategory fits cleanly, **don't force it**. Delete the draft and run `npm run curate -- gap <key> <what it is; what subcategory is missing>`. Gaps feed the taxonomy coverage check, which triggers a revision above 10%.
4. **Fill the fields**:
   - `name`: the project's own spelling and capitalization (`SExtractor`, `N.I.N.A.`).
   - `source`: `open` (an OSI license; a public repo is *not* required, so tarball-only projects like WCSLIB count), `available` (source is published under a non-open license, as with SPICE), or `closed` (no source).
   - `license`: a **current** SPDX expression; `npm run check` rejects deprecated ids. GPL-family licenses need the `-only` or `-or-later` suffix. Decide which from a *source-file header* ("either version N … or (at your option) any later version" → `-or-later`), not from the LICENSE file, since full GPL texts always contain that phrase. Under LGPL v2 §13, a bare license text that names no version counts as `-or-later`. Mixed licensing gets a compound expression (`GPL-2.0-or-later AND LGPL-2.0-or-later`). `available` uses `LicenseRef-<Name>`. Two cases default to `available` + `LicenseRef-<Name>`: published source with *no* license statement anywhere (flag it as uncertain in the report), and permissive terms that are not an OSI license (SOFA's rename-on-modify). `closed` uses `Proprietary` or `Freeware`. The draft leaves `__TODO__` (with a hint) when GitHub only reports a deprecated id.
   - `languages`: the main implementation languages, at most 3. Use `Python`, not `Jupyter Notebook`.
   - `platforms`: only when the project is an application. Leave libraries empty.
   - `standards`: only standards it implements or speaks (`FITS`, `WCS`, `IVOA`, `VOTable`, `SAMP`, `HiPS`, `INDI`, `ASCOM`, `Alpaca`, `SPICE`…).
   - `tags.audience`: `research`, `observatory`, `amateur`, or `education` (one or more). `tags.wavelength`: `optical`, `infrared`, `radio`, `high-energy`, `gw`, or `multi`. Leave `wavelength` empty for wavelength-agnostic tools.
   - `description.en`: one factual sentence of at most about 160 characters that says what it does and for whom, with no marketing language. Don't start with the project name or "A Python package that…"; lead with the function.
   - `description.zh`: the same content in natural Chinese, not a word-for-word translation. Keep standard astronomy terms (测光, 星历, 干涉成像). Product names stay in English.
   - Delete optional keys that stay empty if that makes the file cleaner. The schema defaults them.
5. Logo (optional). Run `npm run logos:candidates -- <slug>` and look at `scripts/out/logos/index.html`. If the project has its own logo (or GitHub organization avatar) of at least about 64px, add `<slug>: <source URL>` to `data/logos.yaml`, then run `npm run logos -- <slug>`. Prefer a project's own square mark over a wide wordmark or parent-org avatar. If no candidate qualifies, add nothing and the project gets a text tile. The rules in AGENTS.md → Logos apply: no personal GitHub avatars, no default GitHub identicons.
6. `npm run check`. It fails while any `__TODO__` remains, and also on a bad category/subcategory pair, a duplicate repo, an invalid enum, or a `data/logos.yaml` entry without a downloaded file.

## Batch mode

1. `npm run curate -- next <n>` lists the next undecided candidates in rank order. `⚠ generic?` means the only source is ASCL and nothing in the name, description or topics mentions astronomy. Those candidates are often general-purpose libraries (FFTW, AMReX), but astronomy-origin tools such as dynesty, healpy and GWpy carry the flag too. Treat it as a prompt to check provenance first, never as a verdict.
2. Run the per-project loop for each one. Fetch READMEs as you go; don't guess from the one-line description.
3. Run `npm run check` once at the end, then `npm run curate -- status`.
4. Report to the user for review. Show one table with every decision: `slug | category/subcategory | zh description` for accepted projects, and `key | reason | note` for rejected ones and gaps. Then report the status line (gap ratio, per-category counts), and flag any classification you were unsure about. The user may overrule a decision. Apply their changes before starting the next batch.

Never deploy or commit as part of this skill.
