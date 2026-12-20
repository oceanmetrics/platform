# Cross-check of the engine against R (`exactextractr`)

`exactextract.json` records what an implementation that shares no code with this package computes for the two things
the engine's place statistics rest on:

1. **The share of every grid cell inside an outline.** For three NOAA sanctuary outlines (`../FKNMS.geojson`,
   `../CINMS.geojson`, `../HIHWNMS.geojson`) on the Coral Reef Watch 5 km grid: `exactextractr::exact_extract()`'s
   `coverage_fraction` of each cell. `gridMask()` is asserted to give the same cells with the same weights.
2. **One day's statistics of a place.** Florida Keys, sea surface temperature, 18 December 2026: `n`, `mean`, `mean_wt`,
   `sd`, `min`, `max`, `p10`, `p90` and `weight_sum` in base R over the cells `exact_extract()` returns from ERDDAP's
   NetCDF. The `stats_daily` template is asserted to give the same numbers from the same request served as Parquet,
   which is what a browser reads.

The test is `test/crosscheck.test.ts`. It needs no R: the JSON is committed. R is needed only to rebuild it.

## What it found

Written on 2026-12-20, it failed on its first run: `gridMask()` left out three boundary cells of the Humpback Whale
sanctuary (15, 14 and 12 % inside the outline). The partial cells were looked for among the neighbours of the cells
whose centre is inside, and a coastal strip narrower than a cell has none. Fixed in 0.1.4 (`CHANGELOG.md`).

## How close the two are

| | measured | bound in the test |
|---|--:|--:|
| one cell's share | at most 8e-5 | 1e-3 |
| the sum of the shares, relative | 1.4e-6 | 2e-5 |
| `n`, `mean`, `sd`, `min`, `max`, `p10`, `p90` | equal to 1e-9 or better | 1e-9 |
| `mean_wt`, in °C | under 1e-5 | 1e-4 |

The small differences are expected: `exactextractr` measures a cell's share in the plane of longitude and latitude, the
engine by area on the sphere.

## Rebuild

```sh
Rscript fixtures/crosscheck/build_exactextract.R     # needs exactextractr, jsonlite, sf, terra (and librarian)
```

Built with R 4.6.1, exactextractr 0.10.1, terra 1.9.50, sf 1.1.3. Never edit the JSON by hand: a change to it is a
change to the script or to its inputs.

## Inputs

- The outlines are this package's own fixtures (NOAA Office of National Marine Sanctuaries, public domain).
- `crw_sst_fknms_20261218.nc` and `.parquet` are one request to a public ERDDAP server in its two formats, NOAA Coral
  Reef Watch daily 5 km sea surface temperature (`dhw_5km`, variable `CRW_SST`), fetched on 2026-12-20:

  ```
  https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.nc?CRW_SST[(2026-12-18T12:00:00Z)][(25.725):1:(24.275)][(-83.175):1:(-80.025)]
  https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.parquet?CRW_SST[(2026-12-18T12:00:00Z)][(25.725):1:(24.275)][(-83.175):1:(-80.025)]
  ```

## The same check on a published record

The published statistics of the live Florida Keys outline (`ONMS:FKNMS`, a different outline from this fixture) were
checked the same way on 2026-12-20, by hand: `n` 532 of 536 cells, `mean`, `sd`, `min`, `max`, `p10` and `p90` equal to
1e-14, `mean_wt` 25.061933 in R against 25.061927 published.
