#!/usr/bin/env bash
# the binary test fixtures (test/fixtures/), made once and committed. needs GDAL (gdal_create, gdal_translate) and duckdb.
#   tiny-cog.tif    a real Cloud Optimized GeoTIFF: 64 x 64, Float32, EPSG:4326 over [-71, 40, -65, 45], DEFLATE
#   tiny.parquet    a real Parquet file: three H3-like cell ids and a value (synthetic numbers)
set -euo pipefail
out="$(cd "$(dirname "$0")/.." && pwd)/test/fixtures"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$out"
gdal_create -q -of GTiff -ot Float32 -outsize 64 64 -bands 1 -burn 0.5 -a_nodata -9999 \
  -a_srs EPSG:4326 -a_ullr -71 45 -65 40 "$tmp/plain.tif"
gdal_translate -q -of COG -co COMPRESS=DEFLATE -co BLOCKSIZE=256 "$tmp/plain.tif" "$out/tiny-cog.tif"
gdalinfo "$out/tiny-cog.tif" | grep -E 'LAYOUT=COG|Size is|Driver' || { echo 'not a COG' >&2; exit 1; }
duckdb -c "COPY (SELECT * FROM (VALUES ('851f1d4bfffffff', 0.25), ('851f1d4ffffffff', 0.5), ('851f1d43fffffff', 0.75)) t(cell_id, value)) TO '$out/tiny.parquet' (FORMAT parquet)"
ls -l "$out/tiny-cog.tif" "$out/tiny.parquet"
