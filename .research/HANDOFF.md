# Riparion Research Handoff

**Repo:** `petrofang/riparion` (local clone: `C:\Users\Gcooper\source\repos\eco\`)
**Research root:** `.research\`
**Owner:** Giles Cooper (petrofang)
**Status as of 2026-12-27:** Raw sources collected and verified. Pipeline committed (`820f56e research`). No derived parameters yet.

---

## 1. Purpose

Riparion (formerly Project Canopy) is a cozy but realistic, educational first-person simulation of a New England forest and watershed, where players restore ecosystems. This research directory exists to **ground the simulation's behavior in real measurements and expert natural history**, so that every ecological parameter in the game can be traced back to a source.

**Your task:** Turn the raw datasets into small, game-loadable JSON parameter files. Each value must record the dataset it came from.

---

## 2. Hard constraints

1. **Do not change existing gameplay or exploration feel.** The current explore-and-observe experience is the part the owner loves most. This work produces *parameters and reference data*. Wiring them into the game is a separate, later decision that the owner approves.
2. **Extend existing systems; don't duplicate them.** The game already has a landscape-clue system (see commits *"Let the land tell its own story: clues that read from a distance, in every season"* and *"Call the frost-split oak an oak"*). Read it before proposing anything clue-related. New findings should feed it, not replace it.
3. **Keep evidence and design separate.** Measured facts go in `params/`. Interpretations and proposed mechanics go in `notes/mechanics/`. Never blur them.
4. **Provenance on every value.** Each derived number carries `source` (HF ID + file + SHA-256) and `method` (how it was computed).
5. **Don't commit third-party content.** Transcripts, article copies, and raw dataset files stay local (gitignored). Commit scripts, lists, manifests, derived params, and notes.
6. **Be honest about gaps.** If a dataset can't support a parameter, say so in the output rather than inventing a plausible number.
7. **Commit identity:** `petrofang <giles.cooper@gmail.com>`. A pre-push hook enforces this.

---

## 3. What exists

```text
.research/
├── HANDOFF.md              ← this file
├── README.md
├── scrape-nef.py           ← New England Forests blog scraper (sitemap-based)
├── ne_forests_links.csv    ← blog post dates/titles/URLs
├── sources.csv             ← 14 catalogued sources + ingestion_status
├── manifest.json           ← per-source collection log (collect.py)
├── collect.py              ← articles, YouTube/archive.org captions, catalog pages
├── datasets.csv            ← Harvard Forest dataset list + file filters
├── fetch_datasets.py       ← downloads HF datasets directly from Harvard Forest
├── datasets/
│   ├── manifest.json       ← per-file URL, SHA-256, size, retrieved_at   (tracked)
│   └── hf001/ hf002/ hf003/ hf011/ hf069/ hf070/ hf106/ hf253/ hf320/ hf443/
│       └── data files + dataset_page.html (methods, units, columns)   (ignored)
└── sources/                                                           (ignored)
    ├── articles/            ← Heinrich, Maloof articles (Markdown)
    ├── catalogs/            ← Harvard Forest, FIA, Tree Atlas, Go Botany, FEMC landing pages
    ├── new_england_forests/ ← full blog corpus (~114 posts), if moved here
    └── video/
        ├── tom-wessels/<video-id>/{metadata.json, transcript.md, *.vtt}
        └── joan-maloof/<item>/{metadata.json, transcript_*.md}
```

Ignored content is rebuilt by running `scrape-nef.py`, `collect.py`, and `fetch_datasets.py`.

**Collection results:**
- `collect.py`: 13 success, 1 manual (Heinrich, *A Naturalist at Large*, a book preview only).
- `fetch_datasets.py`: all packages downloaded and checked (no HTML error pages). Several files are legitimately small (annual summaries, plot coordinates, synthesis tables).

**Pipeline history (so you don't repeat it):**
- The New England Forests Blogger Atom feed is disabled by its owner. The blog was enumerated via `sitemap.xml`.
- The EDI/PASTA API returned HTTP 403 to every request. Datasets are pulled directly from Harvard Forest at `/data/p{NN}/hf{NNN}/{file}`, where `NN = HF number // 10`.
- Caption transcripts are auto-generated where creators didn't supply captions. **Species and scientific names in them are unreliable.**

---

## 4. Datasets

| HF ID | What it is | Riparion use |
|---|---|---|
| HF001 | Fisher Meteorological Station, daily + monthly metric, 2001–2025 | Climate driver |
| HF002 | Simulated hurricane experiment, since 1990 (incl. pit-and-mound file) | Blowdown recovery, tip-up geometry |
| HF003 | Woody plant phenology, 33 species, since 1990 | Leaf-out / leaf-fall calendar |
| HF011 | New England hurricane impacts, 1620–1997 | Disturbance frequency |
| HF069 | EMS Tower biomass: litterfall, decomposition, CWD, soil moisture | Nutrient and debris cycling |
| HF070 | Prospect Hill hydrology: Nelson Brook wetland + Arthur Brook beaver swamp | Beaver hydrology, water temperature |
| HF106 | Understory vegetation, hemlock removal experiment | Understory response to hemlock loss |
| HF253 | ForestGEO 35-ha mapped plot, 2014 + 2019 censuses | Stand structure, spatial patterns |
| HF320 | Pisgah State Forest, ~80 years after the 1938 hurricane | Long-term recovery, salvage vs. none |
| HF443 | Hemlock removal synthesis, 2003–2019 | Girdling (adelgid-like) vs. logging |

**Always read each dataset's `dataset_page.html` for units, column definitions, and missing-value codes before computing anything.**

---

## 5. First four deliverables

Write `derive_params.py` (or one script per target) that outputs to `.research/params/`. Before choosing an output shape, check how the game currently stores and loads its parameters, and match it.

### 5.1 `phenology.json` — from HF003
- **Inputs:** `hf003-06` (species mean spring dates) and `hf003-08` (species mean fall dates). Use `hf003-01` for species names and codes.
- **Output per species:** leaf-out day of year, leaf-fall/color day of year, interannual spread, `n_years`.
- **Note:** The spring-date definitions (bud break vs. 75% leaf size) are in the dataset page. Carry the definition into the output.

### 5.2 `climate_year.json` — from HF001
- **Input:** `hf001-06-daily-m.csv`.
- **Relevant columns:** `airt`, `airtmax`, `airtmin`, `prec` (includes snow water equivalent), `slrt`, `part`, `s10t`, `gspd`, `rh`.
- **Output:** A daily climatology (median and 10th/90th percentiles by day of year). Optionally, a small set of real years (wet, dry, typical) for variety.
- **Watch:** Flagged or missing values. Leap days.

### 5.3 `beaver_hydrology.json` — from HF070
- **Inputs:** `hf070-03` daily and `hf070-04` 15-minute.
- **Key comparison:** Arthur Brook upper pipe (`au.dis`, above the beaver swamp) vs. lower pipe (`al.dis`, below it). These are nested watersheds, so normalize discharge by watershed area (upper about 24 ha, lower about 65 ha; confirm in the dataset page).
- **Output:** Storm peak attenuation, recession behavior, low-flow persistence, and the water temperature difference (`au.wt` vs. `al.wt`) by season. The game's survey lens already shows water temperature, so this one maps directly.
- **Also useful:** Nelson Brook (`nt.dis`) as a contrasting spruce-hemlock wetland. Beaver Swamp stage (`bvs.stg`) for how far the water level swings.
- **Caution:** Upper and lower differ in more than the swamp. Report this as "below vs. above the beaver swamp in a nested watershed," not as a clean experiment.

### 5.4 `tipup_geometry.json` — from HF002
- **Input:** The pit-and-mound file (`hf002-05-pit-mound*.csv`; the exact name may vary).
- **Columns:** `mound_wdth`, `mound_ht`, `mound_thck`, `pit_dpth`, `pit_wdth`, `pit_thck`, `no_saps`, `year`.
- **Output:** Distributions of each dimension (fit or empirical quantiles), how they change over time since 1990, and sapling colonization by mound age.
- **Watch:** Missing-value counts differ by column. `no_saps` is missing for many rows.

### Output format (all files)

```json
{
  "parameter_set": "beaver_hydrology",
  "version": 1,
  "generated_at": "ISO-8601",
  "generator": "derive_params.py@<git sha>",
  "sources": [
    {"hf_id": "HF070", "file": "hf070-03-daily.csv", "sha256": "<from datasets/manifest.json>"}
  ],
  "method": "Plain-language description of the computation",
  "caveats": ["..."],
  "values": { }
}
```

---

## 6. Suggested multi-agent split

| Agent | Job |
|---|---|
| Schema reader | Parse each `dataset_page.html`. Produce a column dictionary (name, unit, missing code) per file. Everything else depends on it. |
| Game reader | Read the existing sim: how parameters are stored and loaded, the ecology tick, the landscape-clue system. Report what format `params/` should take. |
| Phenology + climate | Deliverables 5.1 and 5.2 |
| Hydrology | Deliverable 5.3 |
| Disturbance | Deliverable 5.4. Later, HF320 and HF443 recovery trajectories. |
| Reviewer | Check units, check provenance on every value, and check that no output contains values not traceable to a file. Flags anything that looks invented. |

---

## 7. Later work (not now)

- **Wessels clue mining → existing clue system:** Search `sources/video/tom-wessels/*/transcript.md` for clue terms (`stump|sprout|pasture|wolf|wall|mound|pit|scar|fire|beaver|browse`). Write `notes/mechanics/landscape_clues.md`, one row per clue: *clue → history it implies → transcript file + timestamp → supporting dataset (HF002, HF015, EXPOS) → already in game? (y/n)*.
- **Maloof:** Old-growth indicators (pit-and-mound, large standing dead trees, logs in mixed decay stages, salamander moisture dependence), to define conditions for an "old-growth" status.
- **Heinrich:** Seasonal and behavioral "observer events." Manual source; limited text.
- **USDA FIA:** ME, NH, VT, MA, CT, RI. Tables `PLOT`, `COND`, `TREE`, `SEEDLING`, and the species reference. Checks whether the single Harvard Forest site is typical of the region. DataMart URLs are moving to `datamart.fs2c.usda.gov`.
- **Forest Ecosystem Atlas:** The 148-species list, life-history info, and adaptability scores. Becomes the species traits table.
- **Go Botany:** Traits only (habitat, wetland indicator status, native/introduced, state range). No descriptions or photos.
- **More Harvard Forest candidates:** HF009 (1938 hurricane damage), HF024 EXPOS (wind exposure by slope), HF025 HURRECON, HF015 (land use and forest dynamics), HF030 (acorns and white-footed mice), HF021 (hemlock woolly adelgid), HF032 (Lyford plot).

---

## 8. Verification checks

```powershell
# Any CSV that is actually an HTML error page?
Get-ChildItem .\datasets -Recurse -Include *.csv | ForEach-Object {
    $first = Get-Content $_.FullName -TotalCount 1
    if ($first -match '<!DOCTYPE|<html') { $_.FullName }
}

# Any package not marked success?
(Get-Content .\datasets\manifest.json | ConvertFrom-Json).PSObject.Properties |
    Where-Object { $_.Value.status -ne 'success' } |
    ForEach-Object { "$($_.Name): $($_.Value.status) $($_.Value.error)" }

# Nothing copyrighted or raw staged?
git add .research --dry-run
```

The first two should print nothing. The third should list only scripts, CSV lists, Markdown, manifests, `params/`, and `notes/`.

---

## 9. Git

`.gitignore` already tracks the pipeline and ignores raw content. If adding new tracked folders, extend the `!` re-include rules rather than un-ignoring `.research/` wholesale.

Do not force-push `main` without checking with the owner. History was rewritten once already (2026-12-27) to remove an unwanted title-screen attempt, kept locally as branch `haiku-attempt`.
