#!/usr/bin/env bash
# om-publish.sh: the one publisher of the Ocean Metrics public bucket (build week 6, step 0). it uploads a local folder
# (or one file) to a prefix of BOTH stores, S3 `oceanmetrics.io-public` and R2 `oceanmetrics-io-public-enam` (R2 first, then
# S3), so the freeze is one setting (`OM_STORE=r2` or `--only-r2`) and not twenty edits. it never deletes: no
# `--delete`, rclone `copy` and never `sync`. the per-repo publish scripts it replaces, and the one-line replacement of
# each, are in scripts/om-publish/README.md. public, no secret: the R2 keys come from the rclone wrapper's env file
# (~/.config/oceanmetrics/rclone-r2.sh sources r2.env), the AWS keys from the host's profile.
#
# usage:
#   om-publish.sh [options] <local dir|file> <prefix>      (<prefix> `/` is the bucket root: only the keys index.html, README.md)
#   om-publish.sh get [--only-s3] <key> [<dest>|-]         one object straight from the store (R2), to a file or stdout
#   om-publish.sh ls [--recursive] [--only-s3] <prefix>    keys, sizes and modified times straight from the store (R2)
#   om-publish.sh rewrite --from <host> --to <host> [options] <key.json|prefix>...
#
# a source that is one file is sent by a single-object copy (`rclone copyto`, `aws s3 cp`): the store is asked about
# that key alone, never for a listing of the prefix it lands in (a file into `marine-atlas/` listed all of it before
# 2026-12-03); --keep-history and the immutable guard ask about that key alone too. a folder is synced as before.
#
# upload options:
#   --dry-run            the default: both tools run in their dry-run modes (read-only listings), nothing is written
#   --really             upload
#   --only-r2            R2 only; --only-s3 for S3 only. default: $OM_STORE (both|r2|s3), else r2 (both until the cutover)
#   --keep-history       before overwriting on R2, server-side copy each object that will change to
#                        <top>/_history/<YYYY-MM-DD>/<rest of key> (R2 has no versioning; the first copy of a day is kept)
#   --as <name>          a single file is published under this name (default: its own)
#   --include <glob>     only files whose path (relative to <local>) matches; repeatable. globs are bash patterns over
#                        the whole relative path, `*` crosses `/` (`*.json` is every JSON at any depth)
#   --exclude <glob>     leave out matching files; repeatable (.DS_Store is always left out)
#   --last <glob>        upload the matching files after all others, in the order the options are given; repeatable
#                        (the manifest last: a reader never follows a link to a file that is not there yet)
#   --type <ext>=<type>  the content type of an extension (overrides the table below), e.g. --type 'xml=application/atom+xml'
#   --cache-control <v>  Cache-Control of every file uploaded (e.g. 'no-cache', 'public, max-age=300')
#   --content-encoding <v>  Content-Encoding of every file (e.g. gzip, for a file the caller gzipped)
#   --size-only          compare by size only (default: rclone --checksum, the listing's MD5; aws its size and time)
#   --allow-immutable-rewrite  an immutable key (is_immutable below: the Worker caches it for a year) is never overwritten
#                        with different bytes: the keys are printed and the run stops, exit 3, a dry run too. with this
#                        option the run goes on and prints the URLs whose edge copies must be purged
#
# get and ls (reads, no dry run: they change nothing). the authoritative, uncached read of what is published, with the
# publisher's own credentials, for a build that diffs against what it last published or lists a tree; not through the
# storage Worker or any cache. they read R2 unless the store is s3 (--only-s3 or OM_STORE=s3); `both` reads R2.
#   get <key> [<dest>|-]   the stored bytes of one object to <dest> (a folder: under the key's own name) or to stdout
#                          (`-`, the default; fetched whole to a temporary file first, so a failed read prints nothing).
#                          a gzip-at-rest object comes as stored, gzipped. no such object: exit 4, nothing written.
#   ls <prefix>            one line per entry directly under <prefix>, sorted: "<key><TAB><size><TAB><modified>", the
#                          key whole (from the bucket root), the size in bytes, the time the store received the object
#                          (UTC, RFC 3339); a folder is "<key>/<TAB><TAB>". `ls /` lists the bucket root. the key of
#                          one object lists that object. nothing there: no line, exit 0.
#   ls --recursive <prefix>   every object under <prefix> at any depth, one line each, no folder lines (the bucket
#                          root is refused: `ls --recursive /` would list every object of the bucket)
# there is no rm: om-publish never deletes. a prune is a separate, reviewed `rclone delete --dry-run` per prefix.
#
# rewrite (the cutover's rewrite of published hrefs, @oceanmetrics/catalog/storage rewriteStorageUrls through
# `om-catalog rewrite-storage`): each target is a key ending in .json or a prefix (every *.json under it, --depth N to
# limit). read from S3 (from R2 with --only-r2 or OM_STORE=r2); prints the urls each file would change and a total.
# with --really the changed files are uploaded back to the stores with their Content-Type, Cache-Control and
# Content-Encoding (a gzip-encoded JSON is unzipped to count and zipped again to upload), and --keep-history is on.
# hosts: S3_PATH_STYLE, S3_VIRTUAL_HOST, STORAGE_HOST, WORKER_PREVIEW, s3, s3-virtual, storage, preview or a url;
# --from takes a comma-separated list.
#
# environment: OM_STORE (both|r2|s3), OM_S3_BUCKET (oceanmetrics.io-public), OM_R2_BUCKET (oceanmetrics-io-public-enam, the US bucket since 2026-10-23),
# OM_RCLONE (~/.config/oceanmetrics/rclone-r2.sh: rclone with the remotes s3: and r2:), OM_AWS (aws),
# OM_CATALOG_CLI (packages/catalog/dist/cli.js), OM_HISTORY_DATE (the history folder's date, default today UTC),
# OM_S3_RETIRED (1: the S3 bucket is gone; the stores s3 and both are refused, exit 2, before any call).
#
# R2 alone needs no AWS: with the store r2 (OM_STORE=r2 or --only-r2) every call goes through the rclone wrapper to the
# remote r2: and neither `aws` nor the remote s3: is touched, in any mode (tested: scripts/om-publish.test.ts).
#
# exit: 0 ok, 1 a tool failed, 2 usage or a missing file, 3 an immutable key would be overwritten with different bytes,
# 4 get: no such object.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$HERE")"
S3_BUCKET="${OM_S3_BUCKET:-oceanmetrics.io-public}"
R2_BUCKET="${OM_R2_BUCKET:-oceanmetrics-io-public-enam}"   # US (ENAM), Ben 2026-10-23; the EEUR oceanmetrics-io-public is no longer written (kept until Ben deletes it)
RCLONE="${OM_RCLONE:-$HOME/.config/oceanmetrics/rclone-r2.sh}"
AWS="${OM_AWS:-aws}"
CLI="${OM_CATALOG_CLI:-$ROOT/packages/catalog/dist/cli.js}"
HDATE="${OM_HISTORY_DATE:-$(date -u +%F)}"

TAB=$'\t'
# the bucket root is not a prefix: it is refused, except for these exact keys (the browse page the generator in
# oceanmetrics/places writes at the root), and only as the prefix `/`. the rule is not widened by a pattern.
ROOT_KEYS="index.html README.md"
die() { echo "om-publish: $*" >&2; exit 2; }
usage() { sed -n '9,13p' "$0" | sed 's/^# \{0,3\}//' >&2; exit 2; }

# ---- immutable keys: the storage Worker keeps them in the edge cache for a year ----
# MIRROR of isImmutable(key, 'public') in oceanmetrics/places worker/src/paths.ts (same rule, same cases in
# worker/test/edge.test.ts and scripts/om-publish.test.ts here): change one, change the other in the same breath.
# a key is immutable when it is a public data file (.parquet .pmtiles .tif .tiff .fgb, case-insensitive) with at least three
# path segments, no empty segment and no `_history`, and
#   obis-h3/v<digits>/**                      a release folder
#   marine-atlas/**/<hash>.tif|tiff|pmtiles   16-64 lower-case hex, optionally `_3857`
#   atlas/<collection>/**/v<digits>/**  and  basemap/<set>/**/v<digits>/**   a versioned folder below the collection / set
# never JSON or any other type, gazetteer/, indicators/, _history/, the root files, the unlisted bucket.
# is_immutable <key> -> status 0 when immutable
is_immutable() {
  local key="$1" base mid
  case "/$key/" in *//*|*/_history/*) return 1 ;; esac
  case "$key" in */*/*) ;; *) return 1 ;; esac
  base="${key##*/}"
  case "$base" in   # the extension, any case, after at least one character
    ?*.[pP][aA][rR][qQ][uU][eE][tT]|?*.[pP][mM][tT][iI][lL][eE][sS]|?*.[tT][iI][fF]|?*.[tT][iI][fF][fF]|?*.[fF][gG][bB]) ;;
    *) return 1 ;;
  esac
  mid="${key#*/}"
  case "${key%%/*}" in
    obis-h3)      [[ "${mid%%/*}" =~ ^v[0-9]+$ ]] ;;
    marine-atlas) [[ "$base" =~ ^[0-9a-f]{16,64}(_3857)?\.(tif|tiff|pmtiles)$ ]] ;;
    atlas|basemap) mid="${mid%/*}"; [[ "$mid" == */* ]] && [[ "/${mid#*/}/" =~ /v[0-9]+/ ]] ;;
    *) return 1 ;;
  esac
}
[ "${OM_PUBLISH_ONLY_FUNCTIONS:-}" = 1 ] && { return 0 2>/dev/null || exit 0; }

# ---- the content types by extension ----
# one awk pass over the whole list (a subprocess per file made staging 13,000 files a minute; see README, "Staging speed")
TYPES_OVERRIDE=""   # lines "ext<TAB>type", from --type
# stdin: "<source><TAB><published path>" lines; stdout: the same plus "<TAB><content type>" (empty: the tool guesses).
# the extension is what follows the last `.` of the whole path, lower-cased; no `.` at all: none
add_types() {
  TYPES_OVERRIDE="$TYPES_OVERRIDE" awk -F'\t' '
    BEGIN {
      n = split(ENVIRON["TYPES_OVERRIDE"], L, "\n")
      for (i = 1; i <= n; i++) if (L[i] != "") { k = index(L[i], "\t"); ov[substr(L[i], 1, k - 1)] = substr(L[i], k + 1) }
      T["json"] = "application/json"
      T["geojson"] = "application/geo+json"
      T["parquet"] = "application/vnd.apache.parquet"
      T["pmtiles"] = "application/vnd.pmtiles"
      T["tif"] = T["tiff"] = "image/tiff"
      T["atom"] = "application/atom+xml; charset=utf-8"
      T["xml"] = "application/xml"
      T["md"] = "text/markdown; charset=utf-8"
      T["csv"] = "text/csv; charset=utf-8"
      T["html"] = "text/html; charset=utf-8"
      T["txt"] = "text/plain; charset=utf-8"
      T["png"] = "image/png"
      T["jpg"] = T["jpeg"] = "image/jpeg"
      T["svg"] = "image/svg+xml"
      T["nc"] = "application/x-netcdf"
      T["zip"] = "application/zip"
      T["gz"] = "application/gzip"
    }
    {
      ext = ""
      if (index($2, ".") > 0) { ext = $2; sub(/^.*\./, "", ext); ext = tolower(ext) }
      t = ""
      if (ext in ov && ov[ext] != "") t = ov[ext]; else if (ext in T) t = T[ext]
      print $1 "\t" $2 "\t" t
    }'
}

# ---- options ----
REALLY=0
STORE="${OM_STORE:-r2}"   # R2 is the only store since the mirror stopped (docs/storage-r2-only.md, step d)
HISTORY=0
AS=""
INCLUDES=()
EXCLUDES=()
LASTS=()
CACHE=""
ENCODING=""
SIZE_ONLY=0
ALLOW_IMMUTABLE=0
FROM=""
TO=""
DEPTH=""
RECURSIVE=0
POS=()
MODE=publish
case "${1:-}" in rewrite|get|ls) MODE="$1"; shift ;; esac   # a local folder of that very name is published as ./get, ./ls
while [ $# -gt 0 ]; do
  case "$1" in
    --really) REALLY=1 ;;
    --dry-run) REALLY=0 ;;
    --only-r2) STORE=r2 ;;
    --only-s3) STORE=s3 ;;
    --keep-history) HISTORY=1 ;;
    --as) [ $# -ge 2 ] || die "--as needs a name"; AS="$2"; shift ;;
    --include) [ $# -ge 2 ] || die "--include needs a glob"; INCLUDES+=("$2"); shift ;;
    --exclude) [ $# -ge 2 ] || die "--exclude needs a glob"; EXCLUDES+=("$2"); shift ;;
    --last) [ $# -ge 2 ] || die "--last needs a glob"; LASTS+=("$2"); shift ;;
    --type) [ $# -ge 2 ] && [[ "$2" == *=* ]] || die "--type needs <ext>=<content type>"
            TYPES_OVERRIDE="$TYPES_OVERRIDE$(printf '%s\t%s' "$(printf '%s' "${2%%=*}" | tr '[:upper:]' '[:lower:]')" "${2#*=}")"$'\n'; shift ;;
    --cache-control) [ $# -ge 2 ] || die "--cache-control needs a value"; CACHE="$2"; shift ;;
    --content-encoding) [ $# -ge 2 ] || die "--content-encoding needs a value"; ENCODING="$2"; shift ;;
    --size-only) SIZE_ONLY=1 ;;
    --allow-immutable-rewrite) ALLOW_IMMUTABLE=1 ;;
    --from) [ $# -ge 2 ] || die "--from needs a host"; FROM="$2"; shift ;;
    --to) [ $# -ge 2 ] || die "--to needs a host"; TO="$2"; shift ;;
    --depth) [ $# -ge 2 ] || die "--depth needs a number"; DEPTH="$2"; shift ;;
    --recursive|-r) [ "$MODE" = ls ] || die "$1 is an option of ls"; RECURSIVE=1 ;;
    --delete|--delete-*) die "$1: om-publish never deletes" ;;
    -h|--help) usage ;;
    --*) die "unknown option: $1" ;;
    *) POS+=("$1") ;;
  esac
  shift
done
case "$STORE" in both|r2|s3) ;; *) die "OM_STORE must be both, r2 or s3 (got $STORE)" ;; esac
# the end of the S3 bucket: once OM_S3_RETIRED=1 is set, a run that would touch S3 stops here, before any call
if [ "${OM_S3_RETIRED:-}" = 1 ] && [ "$STORE" != r2 ]; then
  die "the S3 bucket $S3_BUCKET is retired (OM_S3_RETIRED=1) and the store is '$STORE': R2 is the only store, set OM_STORE=r2 or pass --only-r2"
fi
STORES="r2 s3"; [ "$STORE" = r2 ] && STORES="r2"; [ "$STORE" = s3 ] && STORES="s3"
have_rclone() { [ -x "$RCLONE" ] || [ -n "$(command -v "$RCLONE" 2>/dev/null)" ]; }
{ [ "$STORE" = s3 ] && [ "$MODE" = publish ]; } || have_rclone || die "the rclone wrapper $RCLONE is missing (OM_RCLONE)"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/om-publish.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

# a prefix: no leading or trailing slash, not empty, no `..`, never inside _history/
clean_prefix() {
  local p="$1"; p="${p#/}"; p="${p%/}"
  [ -n "$p" ] || die "a prefix is required (the bucket root is not published here)"
  case "/$p/" in */../*|*/./*) die "prefix $1: no . or .. segments" ;; */_history/*) die "prefix $1: _history/ is written only by --keep-history" ;; esac
  printf '%s' "$p"
}

# the history key base of a prefix: <top>/_history/<date>[/<rest>]
history_base() {
  local top="${1%%/*}" rest=""
  [ "$top" != "$1" ] && rest="/${1#*/}"
  printf '%s/_history/%s%s' "$top" "$HDATE" "$rest"
}

# a key or prefix to read: no leading slash, not empty, no empty, . or .. segment (a read may name _history/)
clean_key() {
  local k="${1#/}"
  [ -n "$k" ] || die "a key is required"
  case "/$k/" in *//*|*/../*|*/./*) die "$1: no empty, . or .. segments" ;; esac
  printf '%s' "$k"
}

# the remote a read comes from: R2, unless the store is s3 alone
read_remote() { if [ "$STORE" = s3 ]; then printf 's3:%s' "$S3_BUCKET"; else printf 'r2:%s' "$R2_BUCKET"; fi; }

# ---- one file to one store, by a single-object copy ----
# upload_one <store> <local file> <key> <content type> <cache control> <content encoding>
# rclone copyto asks the store about that one key (a HEAD) and skips identical bytes; aws s3 cp sends it. neither
# lists the prefix the key lands in, which is what `rclone copy` and `aws s3 sync` of a one-file folder did
upload_one() {
  local store="$1" file="$2" key="$3" ctype="$4" cache="$5" enc="$6"
  local dry=""; [ "$REALLY" = 1 ] || dry=1
  if [ "$store" = r2 ]; then
    local args=(copyto "$file" "r2:$R2_BUCKET/$key" --copy-links --stats-one-line --stats 0)
    if [ "$SIZE_ONLY" = 1 ]; then args+=(--size-only); else args+=(--checksum); fi
    [ -n "$ctype" ] && args+=(--header-upload "Content-Type: $ctype")
    [ -n "$cache" ] && args+=(--header-upload "Cache-Control: $cache")
    [ -n "$enc" ] && args+=(--header-upload "Content-Encoding: $enc")
    [ -n "$dry" ] && args+=(--dry-run)
    echo "r2  ${ctype:-(guessed)}  1 file -> r2:$R2_BUCKET/$key${dry:+  (dry run)}"
    "$RCLONE" "${args[@]}"
  else
    local args=(s3 cp "$file" "s3://$S3_BUCKET/$key" --no-progress)
    [ -n "$ctype" ] && args+=(--content-type "$ctype")
    [ -n "$cache" ] && args+=(--cache-control "$cache")
    [ -n "$enc" ] && args+=(--content-encoding "$enc")
    [ -n "$dry" ] && args+=(--dryrun)
    echo "s3  ${ctype:-(guessed)}  1 file -> s3://$S3_BUCKET/$key${dry:+  (dry run)}"
    "$AWS" "${args[@]}"
  fi
}

# ---- one group of files (a staged folder of symlinks) to one store ----
# upload_group <store> <stage dir> <prefix> <content type> <cache control> <content encoding>
upload_group() {
  local store="$1" stage="$2" prefix="$3" ctype="$4" cache="$5" enc="$6" n sub=""
  [ -z "$prefix" ] || sub="/$prefix"   # empty: the bucket root (ROOT_KEYS only)
  n="$(find -L "$stage" -type f | wc -l | tr -d ' ')"
  [ "$n" -gt 0 ] || return 0
  local dry=""; [ "$REALLY" = 1 ] || dry=1
  if [ "$store" = r2 ]; then
    local args=(copy "$stage" "r2:$R2_BUCKET$sub" --copy-links --stats-one-line --stats 0)
    if [ "$SIZE_ONLY" = 1 ]; then args+=(--size-only); else args+=(--checksum); fi
    [ -n "$ctype" ] && args+=(--header-upload "Content-Type: $ctype")
    [ -n "$cache" ] && args+=(--header-upload "Cache-Control: $cache")
    [ -n "$enc" ] && args+=(--header-upload "Content-Encoding: $enc")
    [ -n "$dry" ] && args+=(--dry-run)
    [ -n "$prefix" ] || args+=(--no-traverse)   # the bucket root: a HEAD per file, not a listing of the whole bucket
    echo "r2  ${ctype:-(guessed)}  $n files -> r2:$R2_BUCKET$sub/${dry:+  (dry run)}"
    "$RCLONE" "${args[@]}"
  else
    local args=(s3 sync "$stage" "s3://$S3_BUCKET$sub" --no-progress)
    [ "$SIZE_ONLY" = 1 ] && args+=(--size-only)
    [ -n "$ctype" ] && args+=(--content-type "$ctype")
    [ -n "$cache" ] && args+=(--cache-control "$cache")
    [ -n "$enc" ] && args+=(--content-encoding "$enc")
    [ -n "$dry" ] && args+=(--dryrun)
    echo "s3  ${ctype:-(guessed)}  $n files -> s3://$S3_BUCKET$sub/${dry:+  (dry run)}"
    if [ -n "$prefix" ]; then
      "$AWS" "${args[@]}"
    else   # the bucket root: `s3 sync` would list the whole bucket; the few root keys are copied one by one
      local f
      while IFS= read -r f; do
        args=(s3 cp "$f" "s3://$S3_BUCKET/${f#"$stage"/}" --no-progress)
        [ -n "$ctype" ] && args+=(--content-type "$ctype")
        [ -n "$cache" ] && args+=(--cache-control "$cache")
        [ -n "$enc" ] && args+=(--content-encoding "$enc")
        [ -n "$dry" ] && args+=(--dryrun)
        "$AWS" "${args[@]}"
      done < <(find -L "$stage" -type f | LC_ALL=C sort)
    fi
  fi
}

# stage <dir> <list file of "<source path>\t<published path>"> <source root>: a folder of symlinks mirroring the paths.
# one perl process makes every folder and link (a mkdir, a dirname and an ln per file cost ~8 subprocesses a file)
stage() {
  local dir="$1" list="$2" src="$3" rel
  mkdir -p "$dir"
  if command -v perl >/dev/null 2>&1; then
    perl -e '
      use strict; use File::Path qw(make_path);
      my ($dir, $list, $src) = @ARGV; my %made;
      open(my $fh, "<", $list) or die "stage: $list: $!\n";
      while (my $l = <$fh>) {
        chomp $l; next if $l eq "";
        my ($s, $p) = split /\t/, $l, 2;
        if ((my $d = $p) =~ s{/[^/]*$}{}) { make_path("$dir/$d") unless $made{$d}++ }
        symlink("$src/$s", "$dir/$p") or die "stage: ln -s $src/$s $dir/$p: $!\n";
      }' "$dir" "$list" "$src"
  else   # no perl: the slow way
    while IFS= read -r rel; do
      [ -n "$rel" ] || continue
      mkdir -p "$dir/$(dirname "${rel#*"$TAB"}")"
      ln -s "$src/${rel%%"$TAB"*}" "$dir/${rel#*"$TAB"}"
    done < "$list"
  fi
}

# keep_history <prefix> <stage dir> [<names>]: on R2, copy the objects the stage would overwrite with other bytes to
# _history/. <names> (a file of published paths, one a line) makes the check ask about those keys alone (a HEAD each,
# --files-from-raw --no-traverse) instead of listing the prefix: the single-file publish
keep_history() {
  local prefix="$1" stagedir="$2" names="${3:-}" differ="$TMP/differ.$RANDOM" hb n
  : > "$differ"
  local only=(); [ -z "$names" ] || only=(--files-from-raw "$names" --no-traverse)
  "$RCLONE" check "$stagedir" "r2:$R2_BUCKET/$prefix" --one-way --copy-links --differ "$differ" ${only[@]+"${only[@]}"} >/dev/null 2>&1 || true
  n="$(grep -c . "$differ" || true)"
  hb="$(history_base "$prefix")"
  if [ "$n" -eq 0 ]; then echo "r2  history: nothing overwritten"; return 0; fi
  echo "r2  history: $n overwritten -> r2:$R2_BUCKET/$hb/$( [ "$REALLY" = 1 ] || echo '  (dry run)')"
  sed 's/^/    /' "$differ"
  local args=(copy "r2:$R2_BUCKET/$prefix" "r2:$R2_BUCKET/$hb" --files-from-raw "$differ" --no-traverse --ignore-existing --stats-one-line --stats 0)
  [ "$REALLY" = 1 ] || args+=(--dry-run)
  "$RCLONE" "${args[@]}"
}

# guard_immutable <prefix> <list file of "<source>\t<published path>"> <source root> [single]: stop before anything is sent when a
# key that is_immutable already exists with other bytes (rclone check --one-way: read-only, so a dry run reports it too).
# `single` (the one-file publish) asks about the listed keys alone instead of listing the prefix
guard_immutable() {
  local prefix="$1" list="$2" src="$3" single="${4:-}" cand="$TMP/imm.list" rel pub k n bad="$TMP/imm.bad" differ="$TMP/imm.differ"
  while IFS=$'\t' read -r rel pub; do
    if is_immutable "${prefix:+$prefix/}$pub"; then printf '%s\t%s\n' "$rel" "$pub"; fi
  done < "$list" > "$cand"
  [ -s "$cand" ] || return 0
  have_rclone || die "the rclone wrapper $RCLONE is missing (OM_RCLONE); it checks the immutable keys"
  stage "$TMP/imm" "$cand" "$src"
  local remote="r2:$R2_BUCKET"
  case " $STORES " in *" r2 "*) ;; *) remote="s3:$S3_BUCKET" ;; esac
  : > "$differ"
  local only=()
  if [ -n "$single" ]; then cut -f2 "$cand" > "$TMP/imm.names"; only=(--files-from-raw "$TMP/imm.names" --no-traverse); fi
  # exit 1 means a difference or a missing object: the --differ list is what counts
  "$RCLONE" check "$TMP/imm" "$remote/$prefix" --one-way --copy-links --differ "$differ" ${only[@]+"${only[@]}"} >/dev/null 2>&1 || true
  while IFS= read -r k; do
    if [ -n "$k" ] && is_immutable "${prefix:+$prefix/}$k"; then printf '%s\n' "${prefix:+$prefix/}$k"; fi
  done < "$differ" > "$bad"
  [ -s "$bad" ] || return 0
  n="$(grep -c . "$bad")"
  if [ "$ALLOW_IMMUTABLE" = 1 ]; then
    echo "om-publish: $n immutable key(s) overwritten with different bytes (--allow-immutable-rewrite):"
    sed 's/^/    /' "$bad"
    echo "om-publish: purge the edge copies by URL (Cloudflare cache purge, files):"
    sed 's|^|    https://storage.oceanmetrics.io/|' "$bad"
  else
    echo "om-publish: $n immutable key(s) already exist with different bytes; the storage Worker caches them for a year:" >&2
    sed 's/^/    /' "$bad" >&2
    echo "om-publish: nothing was sent. publish new bytes under a new key or version folder, or pass --allow-immutable-rewrite and purge the edge copies by URL" >&2
    exit 3
  fi
}

matches_any() {   # matches_any <path> <glob>...
  local p="$1" g; shift
  for g in "$@"; do
    # shellcheck disable=SC2053
    [[ "$p" == $g ]] && return 0
  done
  return 1
}

# ---- publish <local> <prefix> ----
publish() {
  local src="$1" prefix files="$TMP/files"
  if [ "$2" = "/" ]; then   # the bucket root: only the exact keys of ROOT_KEYS, and no history folder
    prefix=""
    [ "$HISTORY" = 0 ] || die "--keep-history: the bucket root has no history folder"
  else
    prefix="$(clean_prefix "$2")"
  fi
  [ -e "$src" ] || die "$src does not exist"
  # the list: "<source path relative to root><TAB><published path>"
  local root single=""
  if [ -d "$src" ]; then
    [ -z "$AS" ] || die "--as is for a single file"
    root="$(cd "$src" && pwd)"
    (cd "$root" && find -L . -type f | sed 's|^\./||' | LC_ALL=C sort) | while IFS= read -r rel; do
      case "$rel" in .DS_Store|*/.DS_Store) continue ;; esac
      if [ ${#INCLUDES[@]} -gt 0 ] && ! matches_any "$rel" "${INCLUDES[@]}"; then continue; fi
      if [ ${#EXCLUDES[@]} -gt 0 ] && matches_any "$rel" "${EXCLUDES[@]}"; then continue; fi
      printf '%s\t%s\n' "$rel" "$rel"
    done > "$files"
  else
    root="$(cd "$(dirname "$src")" && pwd)"
    single=1
    printf '%s\t%s\n' "$(basename "$src")" "${AS:-$(basename "$src")}" > "$files"
  fi
  local total; total="$(grep -c . "$files" || true)"
  [ "$total" -gt 0 ] || die "no file to publish in $src"
  if [ -z "$prefix" ]; then
    local bad; bad="$(awk -F'\t' -v ok=" $ROOT_KEYS " 'index(ok, " " $2 " ") == 0 { printf "%s ", $2 }' "$files")"
    [ -z "$bad" ] || die "the bucket root takes only the keys: $ROOT_KEYS (not: ${bad% })"
  fi
  echo "om-publish: $total files from $src -> ${prefix:+$prefix}/ on $STORES$( [ "$REALLY" = 1 ] || echo ' (dry run; --really to upload)')"

  guard_immutable "$prefix" "$files" "$root" "$single"

  # one file: a single-object copy to each store (upload_one), the store never lists the prefix
  if [ -n "$single" ]; then
    local one_rel one_pub one_type st
    IFS=$'\t' read -r one_rel one_pub one_type < <(add_types < "$files")
    for st in $STORES; do
      if [ "$st" = r2 ] && [ "$HISTORY" = 1 ]; then
        stage "$TMP/all" "$files" "$root"
        cut -f2 "$files" > "$TMP/all.names"
        keep_history "$prefix" "$TMP/all" "$TMP/all.names"
      fi
      upload_one "$st" "$root/$one_rel" "${prefix:+$prefix/}$one_pub" "$one_type" "$CACHE" "$ENCODING"
    done
    return 0
  fi

  # the groups, in upload order: the files not matched by --last, by content type; then each --last glob, by type
  local groups="$TMP/groups" i=0 line rel pub t g
  : > "$groups"
  add_types < "$files" > "$TMP/typed"
  local lastnames=() l
  i=0; for l in ${LASTS[@]+"${LASTS[@]}"}; do i=$((i + 1)); lastnames+=("last$(printf '%03d' "$i")"); done
  while IFS=$'\t' read -r rel pub t; do
    g="first"
    if [ ${#LASTS[@]} -gt 0 ]; then
      i=0
      for l in "${LASTS[@]}"; do if [[ "$pub" == $l ]]; then g="${lastnames[$i]}"; break; fi; i=$((i + 1)); done
    fi
    printf '%s\t%s\t%s\t%s\n' "$g" "$t" "$rel" "$pub"
  done < "$TMP/typed" > "$groups"
  # one stage folder per (phase, type)
  local keys; keys="$(cut -f1,2 "$groups" | LC_ALL=C sort -u)"
  local n=0 dirs="$TMP/dirs"
  : > "$dirs"
  while IFS= read -r k; do
    [ -n "$k" ] || continue
    n=$((n + 1))
    awk -F'\t' -v k="$k" '($1 "\t" $2) == k { print $3 "\t" $4 }' "$groups" > "$TMP/g$n.list"
    stage "$TMP/g$n" "$TMP/g$n.list" "$root"
    printf '%s\t%s\n' "$TMP/g$n" "$(printf '%s' "$k" | cut -f2)" >> "$dirs"
  done <<< "$keys"
  # the whole set in one stage, for the history check
  if [ "$HISTORY" = 1 ]; then stage "$TMP/all" "$files" "$root"; fi

  local s d ct
  for s in $STORES; do
    if [ "$s" = r2 ] && [ "$HISTORY" = 1 ]; then keep_history "$prefix" "$TMP/all"; fi
    while IFS=$'\t' read -r d ct; do
      upload_group "$s" "$d" "$prefix" "$ct" "$CACHE" "$ENCODING"
    done < "$dirs"
  done
}

# ---- rewrite --from --to <targets> ----
rewrite() {
  [ -n "$FROM" ] && [ -n "$TO" ] || die "rewrite needs --from and --to"
  [ ${#POS[@]} -gt 0 ] || die "rewrite needs a key or a prefix"
  [ -f "$CLI" ] || die "$CLI not found (run npm run build in the platform checkout, or set OM_CATALOG_CLI)"
  local read_remote="s3:$S3_BUCKET" keys="$TMP/keys" t p
  [ "$STORE" = r2 ] && read_remote="r2:$R2_BUCKET"
  have_rclone || die "the rclone wrapper $RCLONE is missing (OM_RCLONE)"
  : > "$keys"
  for t in "${POS[@]}"; do
    case "$t" in
      *.json) p="$(clean_prefix "$t")"; printf '%s\n' "$p" >> "$keys" ;;
      *) p="$(clean_prefix "$t")"
         "$RCLONE" lsf -R --files-only --filter '- _history/**' --filter '+ *.json' --filter '- *' ${DEPTH:+--max-depth "$DEPTH"} "$read_remote/$p" \
           | sed "s|^|$p/|" >> "$keys" ;;
    esac
  done
  LC_ALL=C sort -u "$keys" -o "$keys"
  local nk; nk="$(grep -c . "$keys" || true)"
  [ "$nk" -gt 0 ] || die "no JSON object under ${POS[*]}"
  echo "om-publish rewrite: $nk JSON objects from $read_remote, $FROM -> $TO$( [ "$REALLY" = 1 ] || echo ' (dry run; --really to rewrite)')"
  mkdir -p "$TMP/src"
  "$RCLONE" copy "$read_remote" "$TMP/src" --files-from-raw "$keys" --no-traverse --stats 0 >/dev/null
  # a gzip-encoded JSON is counted unzipped (and zipped again for the upload)
  local k gz="$TMP/gz"
  : > "$gz"
  while IFS= read -r k; do
    [ -f "$TMP/src/$k" ] || die "$k was not read from $read_remote"
    if [ "$(head -c 2 "$TMP/src/$k" | od -An -tx1 | tr -d ' \n')" = "1f8b" ]; then
      gunzip -c "$TMP/src/$k" > "$TMP/src/$k.plain" && mv "$TMP/src/$k.plain" "$TMP/src/$k"
      printf '%s\n' "$k" >> "$gz"
    fi
  done < "$keys"
  local files=() out
  while IFS= read -r k; do files+=("$TMP/src/$k"); done < "$keys"
  local wflag=""; [ "$REALLY" = 1 ] && wflag="--write"
  out="$(node "$CLI" rewrite-storage --from "$FROM" --to "$TO" $wflag "${files[@]}")"
  printf '%s\n' "$out" | sed "s|$TMP/src/||"
  [ "$REALLY" = 1 ] || return 0

  # ---- --really: upload each changed file with its own headers, history kept on R2 ----
  printf '%s\n' "$out" | awk -F'\t' 'NF == 2 && $1 > 0 { print $2 }' | sed "s|^$TMP/src/||" > "$TMP/changed"
  [ -s "$TMP/changed" ] || { echo "nothing to rewrite"; return 0; }
  # -R --files-only: without -R rclone lists a --files-from list one level deep (a nested key comes back as its folder)
  "$RCLONE" lsjson -M -R --files-only --files-from-raw "$TMP/changed" --no-traverse "$read_remote" > "$TMP/meta.json"
  node -e '
    const meta = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
    const gz = new Set(require("fs").readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean))
    for (const o of meta) {
      const m = o.Metadata ?? {}
      const enc = m["content-encoding"] ?? (gz.has(o.Path) ? "gzip" : "")
      console.log([o.Path, m["content-type"] ?? o.MimeType ?? "application/json", m["cache-control"] ?? "", enc].join("\x1f"))
    }' "$TMP/meta.json" "$gz" > "$TMP/headers"
  [ "$(wc -l < "$TMP/headers" | tr -d ' ')" = "$(wc -l < "$TMP/changed" | tr -d ' ')" ] \
    || die "the stores' metadata lists $(wc -l < "$TMP/headers" | tr -d ' ') of $(wc -l < "$TMP/changed" | tr -d ' ') changed files; nothing uploaded"
  HISTORY=1
  local key ctype cache enc top n=0
  while IFS=$'\x1f' read -r key ctype cache enc; do
    n=$((n + 1))
    top="${key%%/*}"
    mkdir -p "$TMP/up$n/$(dirname "${key#*/}")"
    if [ "$enc" = gzip ]; then gzip -9 -n -c "$TMP/src/$key" > "$TMP/up$n/${key#*/}"; else cp "$TMP/src/$key" "$TMP/up$n/${key#*/}"; fi
    local s
    for s in $STORES; do
      if [ "$s" = r2 ]; then keep_history "$top" "$TMP/up$n"; fi
      upload_group "$s" "$TMP/up$n" "$top" "$ctype" "$cache" "$enc"
    done
  done < "$TMP/headers"
}

# ---- get <key> [<dest>|-] ----
# the stat first (one HEAD): rclone answers a missing key, and a prefix, as an empty folder with exit 0, so a copy alone
# cannot tell "not published" from "published empty", and a copy of a prefix would fetch the whole tree
cmd_get() {
  [ ${#POS[@]} -ge 1 ] && [ ${#POS[@]} -le 2 ] || usage
  local key dest="${POS[1]:--}" remote st
  key="$(clean_key "${POS[0]}")"
  remote="$(read_remote)"
  local failed="om-publish get: could not read $remote/$key"   # a tool's own exit code is not passed on: 4 means absent
  st="$("$RCLONE" lsjson --stat "$remote/$key")" || { echo "$failed" >&2; exit 1; }
  case "$(printf '%s' "$st" | tr -d ' \t\n')" in
    *'"IsDir":false'*) ;;
    *) echo "om-publish get: no object $key in $remote (a prefix is listed by: om-publish.sh ls $key)" >&2; exit 4 ;;
  esac
  if [ "$dest" = - ]; then
    "$RCLONE" copyto "$remote/$key" "$TMP/get/object" >&2 || { echo "$failed" >&2; exit 1; }
    [ -f "$TMP/get/object" ] || { echo "$failed" >&2; exit 1; }
    cat "$TMP/get/object"
  else
    if [ -d "$dest" ]; then dest="${dest%/}/${key##*/}"; fi
    "$RCLONE" copyto "$remote/$key" "$dest" >&2 || { echo "$failed" >&2; exit 1; }
    [ -f "$dest" ] || { echo "$failed" >&2; exit 1; }
    echo "om-publish get: $remote/$key -> $dest" >&2
  fi
}

# ---- ls [--recursive] <prefix> ----
# rclone lsf with the listing's own LastModified (--use-server-modtime: no HEAD per object), UTC. the prefix is given
# with a trailing slash, so rclone lists it as a folder without first asking whether it is an object
cmd_ls() {
  [ ${#POS[@]} -eq 1 ] || usage
  local p="" remote out="$TMP/ls.out" base
  if [ "${POS[0]}" = / ]; then
    [ "$RECURSIVE" = 0 ] || die "ls --recursive needs a prefix: the whole bucket is not listed"
  else
    p="$(clean_key "${POS[0]%/}")"
  fi
  remote="$(read_remote)"
  local args=(lsf --format pst --separator "$TAB" --time-format RFC3339 --use-server-modtime)
  [ "$RECURSIVE" = 0 ] || args+=(-R --files-only)
  base="${p:+$p/}"
  TZ=UTC "$RCLONE" "${args[@]}" "$remote/$base" > "$out" || { echo "om-publish ls: could not list $remote/$base" >&2; exit 1; }
  if [ ! -s "$out" ] && [ -n "$p" ]; then   # nothing under it: the key of one object lists that object
    base=""; [ "$p" = "${p##*/}" ] || base="${p%/*}/"
    TZ=UTC "$RCLONE" lsf --format pst --separator "$TAB" --time-format RFC3339 --use-server-modtime --files-only "$remote/$p" > "$out" \
      || { echo "om-publish ls: could not list $remote/$p" >&2; exit 1; }
  fi
  awk -F'\t' -v base="$base" '$1 != "" { if ($1 ~ /\/$/) print base $1 "\t\t"; else print base $1 "\t" $2 "\t" $3 }' "$out" | LC_ALL=C sort -t "$TAB" -k1,1
}

if [ "$MODE" = get ] || [ "$MODE" = ls ]; then
  [ -z "$FROM$TO$DEPTH$AS$CACHE$ENCODING$TYPES_OVERRIDE" ] && [ "$REALLY$HISTORY$SIZE_ONLY$ALLOW_IMMUTABLE" = 0000 ] \
    && [ ${#INCLUDES[@]} -eq 0 ] && [ ${#EXCLUDES[@]} -eq 0 ] && [ ${#LASTS[@]} -eq 0 ] \
    || die "$MODE takes --only-r2 or --only-s3$( [ "$MODE" = ls ] && echo ', --recursive' ) and nothing else: it reads"
  if [ "$MODE" = get ]; then cmd_get; else cmd_ls; fi
elif [ "$MODE" = rewrite ]; then
  rewrite
else
  [ ${#POS[@]} -eq 2 ] || usage
  [ -z "$FROM$TO$DEPTH" ] || die "--from, --to and --depth are rewrite options"
  publish "${POS[0]}" "${POS[1]}"
fi
