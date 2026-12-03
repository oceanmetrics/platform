# om-publish.sh

The one publisher of the Ocean Metrics public bucket (build week 6, step 0). `scripts/om-publish.sh` uploads a local
folder (or one file) to a prefix of **both** stores, R2 `oceanmetrics-io-public-enam` (the US bucket since 2026-10-23) first, then S3
`oceanmetrics.io-public`, so the freeze is one setting (`OM_STORE=r2` on the mini, or `--only-r2`) and not twenty edits.
It never deletes: no `--delete`, rclone `copy` and never `sync`. The repo holds no secret: R2 goes through the rclone
wrapper `~/.config/oceanmetrics/rclone-r2.sh` (which sources `r2.env`), S3 through the host's AWS profile.

```sh
scripts/om-publish.sh [options] <local dir|file> <prefix>      # <prefix> `/` is the bucket root: only the key index.html
scripts/om-publish.sh get [--only-s3] <key> [<dest>|-]         # one object straight from the store (R2), to a file or stdout
scripts/om-publish.sh ls [--recursive] [--only-s3] <prefix>    # keys, sizes and modified times straight from the store (R2)
scripts/om-publish.sh rewrite --from <host> --to <host> [options] <key.json|prefix>...
```

The verbs are `get`, `ls` and `rewrite`; anything else is a publish. There is **no `rm`**: om-publish never deletes
(a prune is a separate, reviewed `rclone delete --dry-run` per prefix). The end of the S3 bucket is in
[docs/storage-r2-only.md](../../docs/storage-r2-only.md): the runbook, `OM_S3_RETIRED` and the default store.

| option | what it does |
|---|---|
| `--dry-run` | the default: `rclone copy --dry-run` and `aws s3 sync --dryrun` (read-only listings) |
| `--really` | upload |
| `--only-r2`, `--only-s3` | one store; default `$OM_STORE` (`both`, `r2`, `s3`), else `r2` (it was `both` until the cutover) |
| `--keep-history` | before overwriting on R2, a server-side copy of each object that will change to `<top>/_history/<YYYY-MM-DD>/<rest of key>` (R2 has no versioning; the first copy of a day is kept, `--ignore-existing`) |
| `--as <name>` | a single file's published name |
| `--include <glob>`, `--exclude <glob>` | choose files; bash globs over the path relative to `<local>`, `*` crosses `/`; `.DS_Store` is always left out |
| `--last <glob>` | upload the matching files after all others, in the order given (a file takes the first `--last` it matches) |
| `--type <ext>=<type>` | the content type of an extension, over the table |
| `--cache-control <v>`, `--content-encoding <v>` | headers of every file uploaded |
| `--allow-immutable-rewrite` | go on although an immutable key would be overwritten with different bytes (see "Immutable keys"); prints the URLs to purge |
| `--size-only` | compare by size (default: rclone `--checksum`, the listing's MD5; aws its size and time) |

Content types by extension: `json` application/json, `geojson` application/geo+json, `parquet`
application/vnd.apache.parquet, `pmtiles` application/vnd.pmtiles, `tif`/`tiff` image/tiff, `atom`
application/atom+xml, `xml` application/xml, `md` text/markdown, `csv` text/csv, `html` text/html, `txt` text/plain
(those four with charset=utf-8), `png`, `jpg`, `svg`, `nc`, `zip`, `gz`; any other is left to the tool. Each
(phase, type) group is staged as a folder of symlinks and uploaded by one `rclone copy --copy-links` and one
`aws s3 sync`, so both stores get the same files with the same headers.

Exit codes: 0 ok, 1 a tool failed, 2 usage or a missing file, 3 an immutable key would be overwritten with different
bytes, 4 `get`: no such object.

Environment: `OM_STORE`, `OM_S3_BUCKET`, `OM_R2_BUCKET`, `OM_RCLONE` (the wrapper; a missing one stops with its name),
`OM_AWS`, `OM_CATALOG_CLI` (`packages/catalog/dist/cli.js`), `OM_HISTORY_DATE`, `OM_S3_RETIRED` (below).

## One file

A source that is one file is sent by a single-object copy, `rclone copyto <file> r2:<bucket>/<prefix>/<name>` and
`aws s3 cp <file> s3://<bucket>/<prefix>/<name>`, with the same content type (by the published name), headers,
`--checksum` or `--size-only`, and dry-run flags as a folder. The store is asked about that key alone (a HEAD).
Until 2026-12-03 the file was staged as a folder of one and synced like any folder, so `rclone copy` and
`aws s3 sync` listed the whole destination prefix first: a `boot.json` into `marine-atlas/` listed all of
`marine-atlas/` on both stores (the msens session, 2026-11-13). `--keep-history` and the immutable guard ask about
that key alone too (`rclone check --files-from-raw <the name> --no-traverse`, 0.5 s against `marine-atlas/` on
2026-12-03 instead of a listing). A folder is synced as before, a folder holding one file included; the folder
form of the root page (`--include index.html OUT /`) keeps its `--no-traverse` copy. One difference on S3 only:
`aws s3 cp` always sends the file, where `aws s3 sync` skipped one of the same size and time; R2 still skips
identical bytes.

## get and ls: reading the store itself

For a build that must compare with what it last published, or list a tree: the authoritative answer, straight from
the store's own API with the publisher's credentials, never through the storage Worker, its 60-second listing cache
or the edge cache of an immutable key. Both read **R2**, unless the store is `s3` alone (`--only-s3`, `OM_STORE=s3`);
`both` reads R2. They change nothing and have no dry run; an upload option (`--really`, `--keep-history`, ...) is
refused.

```sh
scripts/om-publish.sh get indicators/indicators.json | jq .version     # to stdout
scripts/om-publish.sh get obis-h3/latest.json last/latest.json         # to a file (or into a folder, under its own name)
scripts/om-publish.sh ls obis-h3                                       # what is directly under obis-h3/
scripts/om-publish.sh ls --recursive obis-h3/v20261101 | wc -l         # every object of a release
```

- **`get <key> [<dest>|-]`** writes the stored bytes of one object. To stdout the object is fetched whole to a
  temporary file first (rclone checks its size and MD5), so a failed read prints nothing instead of a truncated body.
  A gzip-at-rest object (`Content-Encoding: gzip`) comes as stored, gzipped: pipe it through `gunzip`. **No such
  object is exit 4**, with nothing written; a prefix is exit 4 too (`ls` lists it). rclone itself answers a missing
  key as an empty folder with exit 0 (`rclone cat` prints nothing, `rclone copyto` copies nothing), so `get` asks
  first (`rclone lsjson --stat`, one HEAD) and a build can tell "not published yet" (4) from "the store did not
  answer" (1).
- **`ls <prefix>`** prints one line per entry directly under the prefix, sorted by key:
  `<key><TAB><size in bytes><TAB><modified>`. The key is whole (from the bucket root), so a line feeds `get`; the
  time is when the store received the object (`--use-server-modtime`: the listing's own `LastModified`, the Worker's
  `uploaded`, no HEAD per object), UTC, RFC 3339. A folder is `<key>/<TAB><TAB>`. `ls /` lists the bucket root. The
  key of one object lists that object. Nothing there prints nothing and exits 0.
- **`ls --recursive <prefix>`** (`-r`) prints every object under the prefix at any depth, one line each, no folder
  lines. The bucket root is refused (it would list every object of the bucket).

The Worker has the same listing for a client without credentials (`?format=json&recursive=1`, places
`worker/README.md`, "Listings"); a publisher uses `ls`, which is not rate limited and not cached.

## R2 alone, and the end of S3

- **`OM_STORE=r2` (or `--only-r2`) needs no AWS at all.** Every call goes through the rclone wrapper to the remote
  `r2:`; neither `aws` nor the wrapper's `s3:` remote is touched, in any mode (folder, one file, `--keep-history`, the
  immutable guard, the root page, `get`, `ls`, `rewrite`). `scripts/om-publish.test.ts` runs each of them on a host
  whose `aws` fails on every call and asserts exit 0, no `aws` call and no `s3:` argument. Reading the script on
  2026-12-03 found no path where R2 alone reached for AWS; the test keeps it so.
- **`OM_S3_RETIRED=1`** is the switch for the day the bucket is gone: with it the stores `s3` and `both` are refused
  with exit 2 and a message naming the way out, before any call, in every mode (an unset `OM_STORE` is `r2` and
  runs). Set it where the publishers get their environment, together with `OM_STORE=r2`; a caller that
  still asks for S3 then fails loudly instead of half-publishing. Only the value `1` retires.
- **The default store is `r2`** (`STORE="${OM_STORE:-r2}"`; it was `both` until the mirror stopped): a caller that
  sets nothing publishes to R2 alone. `OM_STORE=both` or `--only-s3` still reach S3 until `OM_S3_RETIRED=1`.

**Before the cutover, R2 is still the hourly mirror of S3.** `~/.config/oceanmetrics/r2sync.sh` (launchd
`io.oceanmetrics.r2sync`, in no repo) runs `rclone copy --checksum` per prefix with `--filter '- _history/**'`. It ran
`rclone sync` until 2026-11-03. Sync deletes on R2 what S3 lacks, and om-publish writes R2 before S3, so a mirror run
during a publish deleted the new R2 files that S3 did not have yet (obis-h3 v20261101: R2 held 60,862 of 236,073 files
at the count check, and the guard held back `latest.json`). `copy` never deletes. A deletion on S3 therefore no longer
reaches R2: a prune is a separate, reviewed `rclone delete` on both stores. The mirror becomes the nightly
`rclone check` at week 6 step 1.

## Immutable keys

The storage Worker keeps some keys in the edge cache for a year (`Cache-Control: public, max-age=31536000,
immutable`; places `worker/src/paths.ts` `isImmutable(key, store)`): public data files (`.parquet`, `.pmtiles`, `.tif`,
`.tiff`, `.fgb`) under `obis-h3/v<digits>/**`, content-hash-named files of `marine-atlas/**` (16 to 64 lower-case hex
characters, optionally `_3857`), and `v<digits>/` folders below an atlas collection or a basemap set; never JSON,
`gazetteer/`, `indicators/`, `_history/`, the root files or the unlisted bucket. `is_immutable()` in `om-publish.sh`
is the same rule in shell, tested with the Worker's yes/no tables in `scripts/om-publish.test.ts` (each file names
the other: change both together).

Before anything is sent, `om-publish.sh` takes the files of the plan whose key is immutable and compares them with the
store (`rclone check --one-way`, read-only; R2, or S3 with `--only-s3`). A key that exists with **different bytes** stops the run: the keys
are printed, nothing is sent, the exit code is 3. A dry run reports the same, since the check is read-only. A key that
is new, or identical, passes. `--allow-immutable-rewrite` lets the run go on and prints the reminder to purge each edge
copy by URL (`https://storage.oceanmetrics.io/<key>`; the Worker's copy would otherwise serve the old bytes for a year).
The way out of the refusal is a new key or a new version folder, not the flag. The check hashes the immutable files of
the plan locally, the same MD5 pass `--checksum` makes anyway.

## The bucket root

A prefix is required: the bucket root is not published here, so a stray `om-publish.sh dir /` cannot put a file beside
`gazetteer/` and `indicators/`. One explicit exception: the prefix `/` (and nothing else) takes the exact key
`index.html` (`ROOT_KEYS` in the script), the root browse page that `places/scripts/build_browse_pages.py --root`
writes. Any other key under `/` (`README.md`, `gazetteer/index.html`, `index.html.bak`, `xindex.html`), a folder holding
anything else, or `--keep-history` at the root stops with exit 2 before any call. At the root S3 is written with `aws s3 cp` per key and R2 with `rclone copy --no-traverse`: an `aws s3 sync` against the
bucket root lists every object of the bucket (a dry run of it ran for minutes). The rule is a list of keys, not a
pattern; to allow another root file, add its exact name to `ROOT_KEYS` with a test.

## Staging speed

Before anything is copied, every file is given its content type and a symlink in the stage folder of its (phase, type)
group. The first version did that with a subprocess or three per file: `type_for` ran `printf`, `tr`, `awk` and `printf`
in a command substitution, and `stage` ran `dirname`, `mkdir -p` and `ln -s`. That was 6,500 files a minute on the
mini-class laptop that measured it (13,000 a minute on the first live runs), so the 215,000-file obis-h3 release of
2026-11-01 would have spent about 30 minutes staging before the first byte moved. Now the types come from one `awk`
pass over the list (the extension table is the `awk` program in `add_types`, with `--type` overrides read from the
environment), the `--last` groups are matched by bash itself (no subprocess), and one `perl` process makes every
folder and symlink (`perl` is on macOS and every Linux runner; without it `stage` falls back to the slow loop).

Measured with `--dry-run` against a no-op `rclone` and `aws` (so only the staging counts), on a synthetic tree of 50,000
small files in 500 folders, ten extensions (ten groups of 5,000), 2026-10-23:

| | wall time | files a minute | 215,000 files |
|---|---:|---:|---:|
| one subprocess per file (before) | 464 s (7 min 44 s) | 6,500 | 33 min |
| one pass (after) | 6.9 s (user 2.2 s, sys 4.8 s) | 434,000 | 30 s |

The output of the two is byte-identical on that tree (`cmp` of the dry-run output), and `scripts/om-publish.test.ts`
pins the staged plan of a fixture tree (names with spaces, upper-case and missing extensions, a dotted folder,
`.DS_Store`, `--last` chains, `--type` overrides, `--include`/`--exclude`, `--as`, history) against
`scripts/om-publish/staging-plan.golden.json`, recorded from the per-file version. A change of the plan is a change of
what reaches the bucket: regenerate the file only on purpose (`UPDATE_GOLDEN=1 npx vitest run scripts/om-publish.test.ts`).

## rewrite: the cutover's href rewrite

```sh
scripts/om-publish.sh rewrite --from S3_PATH_STYLE --to STORAGE_HOST indicators/indicators.json obis-h3/collection.json atlas
```

Each target is a key ending in `.json` or a prefix (every `*.json` under it, `_history/` left out; `--depth N`
limits). It reads from S3 (R2 with `--only-r2` or `OM_STORE=r2`) through the wrapper, unzips a gzip-encoded JSON to
count it, and prints the urls `rewriteStorageUrls` (`@oceanmetrics/catalog/storage`, through `om-catalog
rewrite-storage`) would move in each file and a total. With `--really` it uploads only the changed files back to the
stores, each with its own Content-Type, Cache-Control and Content-Encoding (read with `rclone lsjson -M`; a gzip file
zipped again), and keeps the R2 history. Hosts: `S3_PATH_STYLE`, `S3_VIRTUAL_HOST`, `STORAGE_HOST`, `WORKER_PREVIEW`,
`s3`, `s3-virtual`, `storage`, `preview` or a url; `--from` takes a comma-separated list. The rollback is the same
command with `--from STORAGE_HOST --to S3_PATH_STYLE`.

The dry run of 2026-10-23 (S3, read-only):

| file | path-style S3 urls | storage urls (already) |
|---|---:|---:|
| `indicators/indicators.json` | 92 | 20 |
| `obis-h3/collection.json` | 45 | 0 |
| `obis-h3/latest.json` | 1 | 0 |
| `gazetteer/index/layers.json` | 1 | 165 |
| `atlas/aquamaps_native/provenance.json` | 5 | 0 |
| `atlas/aquamaps_eov/collection.json` | 1 | 0 |
| `atlas/catalog.json`, the other 47 atlas JSON (collections, Items, `registry_index.json` gzip) | 0 | 0 |
| `indicators/feeds/index.json` | 0 | 326 |

144 path-style urls in 5 of the 53 JSON objects asked for (`indicators/indicators.json`, `obis-h3/collection.json`,
`atlas/` whole, `gazetteer/index/layers.json`), plus `obis-h3/latest.json`; no virtual-hosted url anywhere. The 10
`file.marinesensitivity.org/stac/` children of `atlas/catalog.json` are not a storage host: they move with week 6
step 6. MST's release tables (`model_asset.parquet` and its siblings) are Parquet, not rewritten (decision D7: the
apps rebase them with `rewriteStorageUrls` at read).

## Tests

`scripts/om-publish.test.ts` (in `npm test`) runs the script against a fake `aws` and a fake `rclone` on `PATH`
(`fake/`): each call is a JSON line with the files of the folder it was given, and the fake rclone serves a bucket from
a folder. It asserts the dry-run default, R2 before S3, no `--delete` and no `rclone sync`, the content types, the
headers, `--last`, the filters, `--as`, the stores, the history copy and its key, the missing wrapper, the refused
prefixes, and `rewrite` (the counts, a gzip JSON, `--depth`, and `--really` uploading only the changed files with their
own headers). Since 2026-12-03 also: the single-object copy of one file (no listing of the prefix, the history and
immutable checks by key), `get` (stdout, a file, a folder, a gzip object, exit 4 for a missing key or a prefix, exit 1
for a failing tool), `ls` and `ls --recursive` (the exact lines, UTC, the refused root), R2 alone on a host without
AWS in thirteen modes, and `OM_S3_RETIRED`. The harness pins `OM_STORE=both` and clears `OM_S3_RETIRED`, so the suite
passes on a publisher's host whatever its environment says; one test, "the default store", runs with `OM_STORE`
unset. The fake rclone mirrors what the real one does with a missing object (exit 0 and nothing), checked against R2
on the mini (rclone 1.75.1, 2026-12-03).

## Migration: the publish scripts it replaces

Each moves in its own repo after the cutover (week 6 step 2), when the writers go to both stores. The rows marked
**switched** have moved (2026-10-23); the others still list the one-liner to put in their place. Still by hand, not
switched: erddap-places, MST's writers. (atlas `pipeline/publish.sh` and the `hex_centroids.py` docstring switched 2026-10-23, atlas `f3e10a1`.) `$P` is `../platform/scripts/om-publish.sh` (or a `OM_PUBLISH` variable). Every replacement keeps the
script's order (manifest last) through `--last` or the order of its lines.

| script | what it uploads today | the replacement |
|---|---|---|
| places `scripts/publish_collections.sh` (step 7) | `aws s3 sync catalog/pub/<slug>/ gazetteer/<slug>/ --exclude '.portolan/*'` per slug, then the merged live root `versions.json` and `catalog.json` (`application/json`) | `$P --really --exclude '.portolan/*' --last collection.json "$dir_pub/$s" "gazetteer/$s"`; the roots `$P --really --keep-history "$root_v" gazetteer --as versions.json` and the same with `catalog.json` |
| places `.github/workflows/sync.yml` (index step) | `gazetteer/index/` sync, `layers.json` to `gazetteer/index/` and `gazetteer/` | `$P --really --exclude '.portolan/*' --last layers.json --keep-history "$RUNNER_TEMP/index" gazetteer/index`; `$P --really --keep-history "$lj" gazetteer/index --as layers.json`; `$P --really "$lj" gazetteer --as layers.json` |
| places `scripts/build_h3_membership.py --upload` | `<out>/<slug>/h3/` to `gazetteer/<slug>/h3/` (membership.json last), the layer's `membership` JSON | `subprocess.run([P, "--really", "--last", "membership.json", d, f"gazetteer/{slug}/h3"])` |
| places `scripts/build_browse_pages.py` (by hand; **switched 2026-10-23**: `--publish`, `--really`) | every `*index.html` to the bucket root and under each prefix, `no-cache` | per prefix: `$P --include '*index.html' --cache-control no-cache OUT/<prefix> <prefix>`; the root page: `$P --include index.html --cache-control no-cache OUT /` (the `/` prefix takes only the key `index.html`, see "The bucket root") |
| atlas `pipeline/publish.sh` (default; **switched 2026-10-23**, atlas `f3e10a1`) | `atlas/biotrack_indicators/`, `atlas/aquamaps_native/` (`registry_index.json` gzip -9, `Content-Encoding: gzip`), `atlas/catalog.json` `no-cache`, `atlas-restricted/<ULID>/biotrack_species/` | `$P --really "$stage/biotrack_indicators" atlas/biotrack_indicators`; `$P --really --exclude registry_index.json "$stage/aquamaps_native" atlas/aquamaps_native`; `$P --really --content-encoding gzip "$tmp/registry_index.json" atlas/aquamaps_native` (`gzip -9 -n`, so unchanged bytes are skipped); `$P --really --cache-control no-cache --keep-history "$stage/catalog.json" atlas`; the ULID guard, then `$P --really --exclude collection.json "$stage/biotrack_species" "atlas-restricted/$prefix/biotrack_species"` and `$P --really --cache-control no-cache "$stage/biotrack_species/collection.json" "atlas-restricted/$prefix/biotrack_species"`. A changed re-publish of `atlas/aquamaps_native/registry/v<N>/` exits 3 by design (edge-immutable) |
| atlas `pipeline/publish.sh --only aquamaps_eov` (**switched**) | score and density COGs, then their `_3857` copies, Items, `collection.json` last, `--size-only` | `$P --really --size-only --include 'score_*' --include 'density_*' --include 'items/*' --include collection.json --exclude '*.orig.tif' --last 'score_*_3857.tif' --last 'density_*_3857.tif' --last 'items/*' --last collection.json "$stage/aquamaps_eov" atlas/aquamaps_eov` |
| atlas `pipeline/publish.sh --only aquamaps_native`, `--only catalog` (**switched**) | `collection.json` alone (after a `head-object` read of the registry it names), `catalog.json` alone; both `no-cache` | `$P --really --cache-control no-cache "$stage/aquamaps_native/collection.json" atlas/aquamaps_native`; `$P --really --cache-control no-cache --keep-history --as catalog.json "$stage/catalog.json" atlas` |
| atlas `pipeline/publish.sh --only <restricted>` (**switched**) | one collection to `atlas-restricted/<ULID>/<name>/`, `collection.json` `no-cache` last | the ULID guard stays in the script; then `$P --really --exclude collection.json "$src" "$dest"` and `$P --really --cache-control no-cache "$src/collection.json" "$dest"` |
| atlas `pipeline/scripts/hex_centroids.py` (docstring; **switched**) | `hex_centroids.parquet` to `atlas/biotrack_indicators/` | `$P --really <out> atlas/biotrack_indicators --as hex_centroids.parquet` |
| indicators `scripts/publish_catalog.sh` + `publish_changes.sh` | `values/` (`--delete`), `sanctuarywatch/`, `README.md`, `coverage.parquet`, the change files and feeds, `changes/latest.json`, `indicators.json` last; `public, max-age=300` | `$P --really --keep-history --cache-control "public, max-age=300" --type 'xml=application/atom+xml; charset=utf-8' --last coverage.parquet --last 'changes/*.parquet' --last 'changes/[0-9]*.json' --last 'feeds/*.xml' --last feeds/index.json --last changes/latest.json --last indicators.json "$OUT" indicators`; `$P --really --cache-control "public, max-age=300" scripts/bucket_README.md indicators --as README.md` (the validate steps stay) |
| indicators `om_indicators/publish.py`, the `cmems_place` producer | no upload: `PUBLIC_BASE`, the href root written into `indicators.json` (the 92) | `PUBLIC_BASE = storage_url("indicators/", host=storage_host_from_env())` (`om_extract.storage`) |
| erddap-places `precompute/src/publish.ts` | one `aws s3 cp` per file as it is computed (`PRECOMPUTE_PUBLISH`), content types by extension | `exec(P, ['--really', file, dirname(prefix + '/' + key)])` (one call per file, the order kept by the chain) |
| erddap-places `.github/workflows/stats.yml` (final sync) | `gazetteer/<collection>/` per owned dir with `--delete --exclude '.portolan/*' --exclude 'h3/*'`, then `gazetteer/stats/` | `$P --really --exclude '.portolan/*' --exclude 'h3/*' "$d" "gazetteer/$name"`; `$P --really --exclude '.portolan/*' catalog/gazetteer/stats gazetteer/stats` |
| erddap-places `catalog/publish_places.sh` | the merged root `gazetteer/catalog.json` and `versions.json` | `$P --really --keep-history "$pub_cat" gazetteer --as catalog.json`; the same with `versions.json` |
| erddap-places `.github/workflows/obis-h3.yml` | nothing itself: runs obisindicators' `refresh_obis_h3.sh` in Docker | the wrapper (`run_refresh_docker.sh`) runs the upload on the host, after the container, so the rclone wrapper and `r2.env` never enter the image |
| marinebon/obisindicators `data-raw/refresh_obis_h3.sh` (read-only here) | step f `aws s3 sync "$OUT/" obis-h3/<release>/`; g `latest.json`, g2 `collection.json` (`max-age=300`) | `$P --really "$OUT" "obis-h3/$RELEASE"`; `$P --really --keep-history --cache-control max-age=300 "$latest" obis-h3 --as latest.json`; the same for `collection.json` |
| marinebon/obisindicators `data-raw/deploy_obis_h3.sh` | no write to our bucket (reads `obis-open-data`, swaps the h3t store) | none; it retires with h3t (step 6). The repo has no `publish.sh` |
| workflows `aquamaps_eov.qmd` (upload chunk; **switched 2026-10-23**) | `aws s3 sync dir_out atlas/aquamaps_eov/ --delete`, then a read-back check | `rewrite` with the explicit file list, no deletes (see the notebook's text): `system2(P, c("--really", "--keep-history", "--last", "collection.json", "--include", ..., dir_out, "atlas/aquamaps_eov"))` |
| workflows `R/eov_share.R` | no upload: `base_url` path-style S3, written into the EOV Items | `base_url = "https://storage.oceanmetrics.io/atlas/aquamaps_eov"` at the cutover (R has no twin; one constant) |
| platform `scripts/basemap/build_gebco.sh` (step upload; **switched 2026-10-23**; versioned keys added the same day, map 0.3.5) | `aws s3 cp` per `.pmtiles` to `$S3_DEST` (an `S3_ENDPOINT` for R2) | per set `$P --really --include '*.pmtiles' "$OUT/gebco" basemap/gebco/v$V` and `"$OUT/osm" basemap/osm/v$V` (`$V` = `BASEMAP_VERSION` or the newest archive's date: an edge-immutable `v<digits>/` folder), then the unversioned keys for map <= 0.3.4: `$P --really --include 'gebco/*.pmtiles' --include 'osm/*.pmtiles' "$OUT" basemap` (the work files under `$OUT/work` are also `.pmtiles`, hence the two globs; `UPLOAD_MODE=--dry-run` lists) |
| `~/.config/oceanmetrics/r2sync.sh` (launchd, in no repo) | `rclone copy s3: r2:` per prefix every hour, with `--filter '- _history/**'` (`rclone sync` until 2026-11-03, when it deleted a publish's R2 files mid-upload) | not replaced: it becomes the nightly `rclone check --one-way --checksum` (week 6 step 1) |
| MarineSensitivity/workflows `stage_publish.qmd` and nine more | `marine-atlas/` (44 of the 72 GB) | MST's repo, with Ben's approval |

**What changes in behaviour.** Three writers sync with `--delete` today: indicators `values/`, the erddap-places
collection dirs and the EOV product. om-publish never deletes, so a values file or an Item a build no longer writes
stays on both stores. A stale file is not linked by the new manifest, so readers never see it; a prune, when one is
wanted, is a separate, reviewed `rclone delete --dry-run` per prefix.
