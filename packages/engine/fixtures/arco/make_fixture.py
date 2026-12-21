"""The synthetic Copernicus Marine ARCO fixture of `@oceanmetrics/engine/cmems-arco` (test/cmemsArco.test.ts), and the
answers the engine must give, computed by the published rule itself: om_extract.readers.copernicus (`windows`,
`cell_means`) over the store as xarray decodes it.

What it writes, under this folder:
- `store/geoChunked.zarr/`: a Zarr v2 store laid out as Copernicus Marine's are (consolidated `.zmetadata`, blosc lz4 with
  the byte shuffle, `time` in hours since 1950-01-01, an `elevation` axis negative and ascending, the surface last):
  `tos` int16 (time, elevation, latitude, longitude) with scale_factor, an integer add_offset and fill -32767, as
  thetao; `chlx` float32 (time, latitude, longitude) with fill 9.969209968386869e36, as chl. 14 months, a 12 x 16 lattice
  at 0.25 degrees, small chunks so a place spans several, land that is always fill, a month with no value inside, and an
  all-fill chunk that is not written (the store answers 403 for it, as S3 does).
- `stac/SYNTH_PRODUCT_000_001/`: the product's STAC (two versions of the dataset and a part) and the newest item.
- `place.geojson`: a MultiPolygon: an outline with a hole, a horizontal top edge on a row, a vertical edge on a column,
  and a triangle whose apex is a cell centre (shapely counts every centre on a boundary).
- `expected.json`: per case, om-extract's `cell_means` (times, mean, sd, n per step, cells) and the cells inside as
  shapely `intersects_xy` finds them.
- `blosc/`: blosc frames numcodecs writes (several blocks with a leftover, 4 splits, no shuffle, a plain copy, zstd,
  the bit shuffle) for the decoder's own tests.

Run from a Python that has numcodecs, zarr, xarray, shapely and om_extract (the oceanmetrics/indicators environment has
them all):
  ~/Github/oceanmetrics/indicators/.venv/bin/python -I packages/engine/fixtures/arco/make_fixture.py
Never edit the outputs by hand.
"""
import json
import shutil
from pathlib import Path

import numcodecs
import numpy as np
import shapely
import shapely.geometry
import xarray as xr
from om_extract.readers.copernicus import cell_means, windows

HERE = Path(__file__).resolve().parent
STORE = HERE / "store" / "geoChunked.zarr"
PRODUCT = "SYNTH_PRODUCT_000_001"
DATASET = "synth_mod_glo_0.25deg_P1M-m"
BLOSC = numcodecs.Blosc(cname="lz4", clevel=5, shuffle=numcodecs.Blosc.SHUFFLE)

# ---- the store ----
months = np.array([f"2024-{m:02d}-01" for m in range(1, 13)] + ["2025-01-01", "2025-02-01"], dtype="datetime64[ns]")
lat = (10.0 + 0.25 * np.arange(12)).astype("float32")
lon = (20.0 + 0.25 * np.arange(16)).astype("float32")
elev = np.array([-5.078, -1.556, -0.494], dtype="float32")
rng = np.random.default_rng(20261221)
nt, nz, ny, nx = len(months), len(elev), len(lat), len(lon)

land = np.zeros((ny, nx), bool)
land[0:3, 0:2] = True          # a corner of land, inside the outline
land[6, 9] = True
tos = rng.integers(2000, 12000, size=(nt, nz, ny, nx)).astype("int16")
tos[:, :, land] = -32767
tos[2, -1, 4, 6] = -32767      # one sea cell without a value one month
tos[10:, :, 8:12, 8:16] = -32767   # the last time chunk of tile (2, 1): every value fill, so the chunk is not written
chlx = rng.uniform(0.05, 3.0, size=(nt, ny, nx)).astype("float32")
chlx[:, land] = np.float32(9.969209968386869e36)
chlx[7] = np.float32(9.969209968386869e36)   # a month with no value anywhere

ds = xr.Dataset(
  {"tos": (("time", "elevation", "latitude", "longitude"), tos,
           {"units": "degrees_C", "standard_name": "sea_surface_temperature", "scale_factor": 0.001, "add_offset": 20}),
   "chlx": (("time", "latitude", "longitude"), chlx, {"units": "mg m-3"})},
  coords={"time": months, "elevation": ("elevation", elev, {"units": "m", "positive": "up"}),
          "latitude": ("latitude", lat, {"units": "degrees_north"}), "longitude": ("longitude", lon, {"units": "degrees_east"})},
  attrs={"title": "synthetic fixture of @oceanmetrics/engine/cmems-arco"})
enc = {
  "tos": {"chunks": (5, 2, 4, 8), "compressors": (BLOSC,), "_FillValue": -32767},
  "chlx": {"chunks": (5, 4, 8), "compressors": (BLOSC,), "_FillValue": np.float32(9.969209968386869e36)},
  "time": {"units": "hours since 1950-01-01", "calendar": "gregorian", "dtype": "float64", "chunks": (10,), "compressors": (BLOSC,)},
  "elevation": {"compressors": (BLOSC,)}, "latitude": {"compressors": (BLOSC,)}, "longitude": {"compressors": (BLOSC,)},
}
if STORE.parent.exists():
  shutil.rmtree(STORE.parent)
ds.to_zarr(STORE, mode="w", zarr_format=2, consolidated=True, encoding=enc)
# a store written by zarr 3 keeps every key; Copernicus Marine's (and zarr 2's) leave an all-fill chunk out: do the same
for v, shape, fill in (("tos", (5, 2, 4, 8), -32767), ("chlx", (5, 4, 8), np.float32(9.969209968386869e36))):
  for f in (STORE / v).iterdir():
    if not f.name[0].isdigit():
      continue
    raw = np.frombuffer(numcodecs.Blosc().decode(f.read_bytes()), dtype="<i2" if v == "tos" else "<f4")
    if np.all(raw == fill):
      f.unlink()

# ---- the catalogue ----
stac = HERE / "stac" / PRODUCT
if stac.exists():
  shutil.rmtree(stac)
item_id = f"{DATASET}_202411"
(stac / item_id).mkdir(parents=True)
(stac / "product.stac.json").write_text(json.dumps({
  "type": "Collection", "id": PRODUCT, "title": "Synthetic Ocean Reanalysis", "sci:doi": "10.0000/synth-00001",
  "license": "proprietary",
  "links": [
    {"rel": "item", "href": f"{DATASET}_202311/dataset.stac.json", "title": "Monthly, older version"},
    {"rel": "item", "href": f"{item_id}/dataset.stac.json", "title": "Monthly"},
    {"rel": "item", "href": f"{DATASET}_202411--ext--coords/dataset.stac.json", "title": "Statics (coordinates)"},
    {"rel": "item", "href": f"synth_mod_glo_0.25deg_P1D-m_202411/dataset.stac.json", "title": "Daily"},
  ]}, indent=1) + "\n")
(stac / item_id / "dataset.stac.json").write_text(json.dumps({
  "type": "Feature", "id": item_id, "collection": PRODUCT,
  "assets": {"geoChunked": {"href": f"https://store.example.org/arco/{PRODUCT}/{item_id}/geoChunked.zarr",
                            "type": "application/vnd+zarr", "roles": ["data"]}}}, indent=1) + "\n")

# ---- the place ----
outline = [(20.4, 10.1), (22.6, 10.1), (22.6, 12.0), (20.5, 12.0), (20.5, 11.25), (20.25, 11.25), (20.4, 10.1)]
hole = [(21.1, 10.6), (21.6, 10.6), (21.6, 11.1), (21.1, 11.1), (21.1, 10.6)]
column = [(21.0, 10.75), (21.0, 11.75), (20.9, 11.75), (20.9, 10.75), (21.0, 10.75)]   # an edge on the column lon 21.0, outside the hole
apex = [(22.9, 10.6), (23.4, 10.6), (23.0, 11.5), (22.9, 10.6)]                    # its apex is the centre (23.0, 11.5)
geom = shapely.geometry.MultiPolygon([(outline, [hole]), (column, []), (apex, [])])
geom = shapely.make_valid(geom) if not geom.is_valid else geom
feature = {"type": "Feature", "properties": {"place_id": "SYNTH:1"}, "geometry": shapely.geometry.mapping(geom)}
(HERE / "place.geojson").write_text(json.dumps(feature) + "\n")

# ---- the answers: om-extract's rule over the store as xarray decodes it ----
opened = xr.open_zarr(STORE, consolidated=True)
step = float(lon[1] - lon[0])
lons, lats = np.meshgrid(lon, lat)
inside = shapely.intersects_xy(geom, lons, lats)
cells = [[float(lat[j]), float(lon[i])] for j, i in zip(*np.nonzero(inside))]

def series(da, start=None, end=None):
  wins = windows(geom, step, step, (float(lon[0]), float(lon[-1])), (float(lat[0]), float(lat[-1])))
  arrays = []
  for x0, y0, x1, y1 in wins:
    a = da.sel(longitude=slice(x0, x1), latitude=slice(y0, y1))
    if start or end:
      a = a.sel(time=slice(start, end))
    arrays.append(a.load())
  s = cell_means(arrays, geom)
  return {"dtype": str(arrays[0].dtype), "windows": [list(w) for w in wins], "times": [t.isoformat() for t in s.times],
          "mean": s.mean, "sd": s.sd, "n": s.n_cells, "cells": s.cells}

surface = int(np.argmin(np.abs(elev)))
cases = {
  "tos_surface": series(opened["tos"].isel(elevation=surface)),
  "tos_level_1.5m": series(opened["tos"].isel(elevation=int(np.argmin(np.abs(np.abs(elev) - 1.5))))),
  "tos_2024-06_to_2024-12": series(opened["tos"].isel(elevation=surface), "2024-06-01", "2024-12-31"),
  "chlx": series(opened["chlx"]),
}
# numpy's pairwise sum of a row (np.sum(axis=-1), as cell_means sums the cells), where a running sum would differ
pw = rng.uniform(-1e3, 1e3, size=(1, 300)) * 10.0 ** rng.integers(-6, 7, size=300)
running = 0.0
for v in pw[0]:
  running += float(v)
pairwise = {"values": [float(v) for v in pw[0]], "sum": float(pw.sum(axis=-1)[0]), "running": running}
assert pairwise["sum"] != running, "pick values whose pairwise and running sums differ"
(HERE / "expected.json").write_text(json.dumps({
  "made_by": "fixtures/arco/make_fixture.py (om_extract.readers.copernicus cell_means; never edit by hand)",
  "product": PRODUCT, "dataset": DATASET, "item": item_id, "cells": cells, "pairwise": pairwise, "cases": cases}, indent=1) + "\n")

# ---- blosc frames for the decoder's own tests ----
bl = HERE / "blosc"
if bl.exists():
  shutil.rmtree(bl)
bl.mkdir()
i = np.arange(150_000)          # 300,000 bytes: blosc's own block size (262,144 at clevel 5) and a leftover block
frames = {
  "i2_blocks": (numcodecs.Blosc("lz4", 5, numcodecs.Blosc.SHUFFLE), ((i * 37) % 3001 - 1500).astype("<i2")),
  "f4_splits": (numcodecs.Blosc("lz4", 5, numcodecs.Blosc.SHUFFLE), ((np.arange(3000) % 97) * 0.25 - 12).astype("<f4")),
  "i4_noshuffle": (numcodecs.Blosc("lz4", 5, numcodecs.Blosc.NOSHUFFLE), (np.arange(3000) % 50 - 25).astype("<i4")),
  "u1_memcpy": (numcodecs.Blosc("lz4", 5, numcodecs.Blosc.NOSHUFFLE), (((np.arange(1000, dtype=np.uint64) * 2654435761) & 0xFFFFFFFF) >> 24).astype("u1")),
  "zstd": (numcodecs.Blosc("zstd", 5, numcodecs.Blosc.SHUFFLE), np.arange(1000, dtype="<i2")),
  "bitshuffle": (numcodecs.Blosc("lz4", 5, numcodecs.Blosc.BITSHUFFLE), np.arange(1000, dtype="<i2")),
}
flags = {}
for name, (codec, arr) in frames.items():
  b = codec.encode(arr)
  (bl / f"{name}.blosc").write_bytes(b)
  flags[name] = {"flags": b[2], "typesize": b[3], "nbytes": int.from_bytes(b[4:8], "little"),
                 "blocksize": int.from_bytes(b[8:12], "little"), "dtype": arr.dtype.str}
(bl / "frames.json").write_text(json.dumps(flags, indent=1) + "\n")
print(json.dumps({k: {"n": len(v["mean"]), "cells": v["cells"], "dtype": v["dtype"]} for k, v in cases.items()}))
print("inside", len(cells), "frames", flags)
print("files", sum(1 for _ in STORE.rglob("*") if _.is_file()), "bytes", sum(f.stat().st_size for f in HERE.rglob("*") if f.is_file()))
