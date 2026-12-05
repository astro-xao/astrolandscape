---
name: astrolandscape
description: Find and compare astronomy software (FITS/WCS libraries, ephemerides, telescope and camera control, plate solving, guiding, data reduction pipelines, photometry, spectroscopy, MCMC/model fitting, N-body and hydro simulation, VO data access, planetarium and image viewers, astronomy ML) with a health score for each open-source project. Use when the user asks which astronomy/astrophysics tool or library to use, whether a project is still maintained, or for alternatives to one.
---

# AstroLandscape search

AstroLandscape (https://landscape.huxulm.dev) is a curated catalogue of astronomy software. Each open-source project has a 0–100 **health score** computed from public GitHub activity. The score combines activity, community, adoption, sustainability, and an academic bonus for projects in the ASCL. `null` means the project is closed source or not on GitHub. It does not mean the project is unhealthy. A `stale` flag means no commits for 2+ years. An `archived` flag means the maintainers archived it.

## How to search

Run the CLI with `--json`. It needs Node 22+ and caches the catalogue locally after the first call:

```sh
npx -y astrolandscape-search "<need in a few words>" --json [--language Python] [--category <id>] [--min-health 60] [--limit 10]
npx -y astrolandscape-search get <slug> --json                    # full record with the health breakdown
npx -y astrolandscape-search categories --json                    # category ids for --category
npx -y astrolandscape-search alternatives <slug> [--rust-only] --json  # modern/Rust replacements & same-subcategory peers
npx -y astrolandscape-search gaps [--category <id>] [--limit 10] --json  # auto-ranked legacy & non-OSI Rust gaps from /api/radar.json
```

- Query with the user's need, not their whole sentence: `"plate solving"`, `"fits rust"`, `"autoguiding"`, `"n-body gpu"`. Chinese queries work too (`导星`, `测光`).
- Add `--lang zh` when answering in Chinese, so descriptions and category names come back in Chinese.
- If a query returns nothing, broaden it or drop filters before concluding that no tool exists.

If the `astrolandscape` MCP server is configured (`npx -y astrolandscape-search mcp`), call its `search_projects`, `get_project`, `list_categories`, `find_alternatives`, and `rust_gaps` tools instead.

## How to answer

- Recommend 1–3 projects that fit the stated need, with one line each on why. Give the health score and its meaning when maintenance matters, for example "health 92, very active" or "stale: no commits since 2022".
- Link the repo or homepage and the AstroLandscape page (`url`).
- Point out license constraints when relevant: `available` means the source is visible but the license is not open, like SPICE. `closed` means commercial or freeware.
- The catalogue is curated, not exhaustive. If nothing fits, say so and suggest what to search for elsewhere, such as ASCL or PyPI.
