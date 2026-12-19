#!/usr/bin/env bash
# regenerate fx_alias/ alone (needs the duckdb CLI with the spatial extension); make_fixtures.sh calls it:
#   bash test/fixtures/make_alias_fixtures.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p fx_alias/places fx_alias/noaa_sanctuaries fx_alias/fx_mpa fx_alias/index_old fx_alias/index_both fx_alias/index_new
duckdb -bail <<'SQL'
LOAD spatial;

CREATE TEMP TABLE sanct AS
SELECT * FROM (VALUES
  ('CINMS', 'Channel Islands National Marine Sanctuary', 15800.0, 'POLYGON((-120.6 33.3,-118.9 33.3,-118.9 34.2,-120.6 34.2,-120.6 33.3))'),
  ('FKNMS', 'Florida Keys National Marine Sanctuary',    47000.0, 'POLYGON((-83.1 24.3,-80.1 24.3,-80.1 25.7,-83.1 25.7,-83.1 24.3))')
) t(code, name, area_km2, wkt);

-- a collection parquet in the shape of fx_leases (the area is a round number of the square, not computed)
CREATE TEMP MACRO collection(prefix, authority) AS TABLE
  SELECT prefix || code AS place_id, authority AS authority, code AS source_id, name, 'sanctuary' AS place_type, 'active' AS status,
         area_km2::DOUBLE AS area_km2,
         {'xmin': ST_XMin(g), 'ymin': ST_YMin(g), 'xmax': ST_XMax(g), 'ymax': ST_YMax(g)} AS bbox,
         ST_AsWKB(g) AS geometry
  FROM (SELECT *, ST_GeomFromText(wkt) AS g FROM sanct)
  ORDER BY place_id;

COPY (FROM collection('NMS:', 'NMS'))   TO 'fx_alias/places/places.parquet'           (FORMAT parquet, COMPRESSION snappy);
COPY (FROM collection('ONMS:', 'ONMS')) TO 'fx_alias/noaa_sanctuaries/places.parquet' (FORMAT parquet, COMPRESSION snappy);
COPY (
  SELECT 'MPAI:FK1' AS place_id, 'MPAI' AS authority, 'FK1' AS source_id, name, 'mpa' AS place_type, 'active' AS status, area_km2, bbox, geometry
  FROM collection('x', 'x') WHERE source_id = 'FKNMS'
) TO 'fx_alias/fx_mpa/places.parquet' (FORMAT parquet, COMPRESSION snappy);

-- the index rows of the three collections, in the schema of index/places_index.parquet (scripts/build_index.py)
CREATE TEMP TABLE idx AS
SELECT place_id::VARCHAR AS place_id, name::VARCHAR AS name, authority::VARCHAR AS authority, place_type::VARCHAR AS place_type,
       'Polygon'::VARCHAR AS geom_type, collection::VARCHAR AS collection,
       {'xmin': bbox.xmin, 'ymin': bbox.ymin, 'xmax': bbox.xmax, 'ymax': bbox.ymax} AS bbox,
       ((bbox.xmin + bbox.xmax) / 2)::DOUBLE AS centroid_lon, ((bbox.ymin + bbox.ymax) / 2)::DOUBLE AS centroid_lat,
       area_km2::DOUBLE AS area_km2, 'CC-PDDC'::VARCHAR AS license,
       (CASE collection WHEN 'places' THEN 'Legacy sanctuaries fixture. Processed by Ocean Metrics.'
                        WHEN 'noaa_sanctuaries' THEN 'NOAA Office of National Marine Sanctuaries (fixture). Processed by Ocean Metrics.'
                        ELSE 'MPA Inventory (fixture). Processed by Ocean Metrics.' END)::VARCHAR AS attribution,
       '1.0.0'::VARCHAR AS version, '2026-12-19T12:00:00Z'::VARCHAR AS updated,
       -- the three copies of the Florida Keys are one place
       (CASE WHEN source_id IN ('FKNMS', 'FK1') THEN 'noaa_sanctuaries/ONMS:FKNMS' END)::VARCHAR AS group_id,
       source_id::VARCHAR AS source_id, NULL::VARCHAR AS url, NULL::VARCHAR AS keywords
FROM (SELECT 'places' AS collection, * FROM read_parquet('fx_alias/places/places.parquet')
      UNION ALL BY NAME SELECT 'noaa_sanctuaries' AS collection, * FROM read_parquet('fx_alias/noaa_sanctuaries/places.parquet')
      UNION ALL BY NAME SELECT 'fx_mpa' AS collection, * FROM read_parquet('fx_alias/fx_mpa/places.parquet'));

COPY (FROM idx WHERE collection <> 'noaa_sanctuaries' ORDER BY collection, place_id) TO 'fx_alias/index_old/places_index.parquet'  (FORMAT parquet, COMPRESSION zstd);
COPY (FROM idx ORDER BY collection, place_id)                                        TO 'fx_alias/index_both/places_index.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (FROM idx WHERE collection <> 'places' ORDER BY collection, place_id)           TO 'fx_alias/index_new/places_index.parquet'  (FORMAT parquet, COMPRESSION zstd);
SQL

# the three manifests: fx_mpa first (manifest order is the walk order of an unpinned getPlace), then the sanctuary layers.
# search_rank puts fx_mpa first (0), then noaa_sanctuaries (1), then the legacy copy (2), so a test can see `prefer` work.
python3 - <<'PY'
import json
def layer(slug, title, authority, rank):
    return {
        "slug": slug, "title": title, "collection": slug, "kind": "vector", "raster": None, "display": None,
        "pmtiles": f"https://storage.oceanmetrics.io/gazetteer/{slug}/places.pmtiles", "source_layer": slug, "geom_type": "Polygon",
        "n": 1 if slug == "fx_mpa" else 2, "updated": "2026-12-19T12:00:00Z", "version": "1.0.0", "paint": {}, "authority": authority,
        "place_type": "mpa" if slug == "fx_mpa" else "sanctuary", "bbox": [-120.6, 24.3, -80.1, 34.2],
        "attribution": f"{title}. Processed by Ocean Metrics.", "attribution_html": f"{title}. Processed by Ocean Metrics.",
        "license": "CC-PDDC", "license_url": None, "citation": f"{title}.", "search_rank": rank, "access": "public",
    }
mpa = layer("fx_mpa", "MPA Inventory (fixture)", "MPAI", 0)
old = layer("places", "Legacy sanctuaries fixture", None, 2)
new = layer("noaa_sanctuaries", "NOAA Office of National Marine Sanctuaries (fixture)", "ONMS", 1)
for name, layers in (("old", [mpa, old]), ("both", [mpa, old, new]), ("new", [mpa, new])):
    with open(f"fx_alias/layers_{name}.json", "w") as f:
        json.dump({"schema": 1, "generated": "2026-12-19T00:00:00Z", "base": "https://storage.oceanmetrics.io/gazetteer/", "layers": layers}, f, indent=1)
        f.write("\n")
PY
