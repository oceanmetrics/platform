# local end-to-end run of stacsdm4py against the om-sdm-publish Worker on 127.0.0.1 (docs/local-e2e.md):
# one Parquet table keyed to H3 cells with a mean and its standard error, listed as two assets that share an href
import hashlib, json, os, shutil, urllib.request

# a public bucket address (r2.dev) answers 403 to urllib's default user agent, so name the client
_opener = urllib.request.build_opener()
_opener.addheaders = [("User-Agent", "om-sdm-publish-e2e")]
urllib.request.install_opener(_opener)
from pathlib import Path

import pandas as pd
import stacsdm4py as sdm

API = os.environ.get("E2E_API", "http://127.0.0.1:8799/v1")  # staging: its workers.dev url + /v1
work = Path(os.environ["E2E"]) / "py"
shutil.rmtree(work, ignore_errors=True)
items_dir = work / "catalog" / "e2e-tables" / "items"
items_dir.mkdir(parents=True)

block = sdm.describe("density", "gam", "Example Marine Institute", taxon=sdm.taxon("Gadus morhua", "Atlantic cod"))
df = pd.DataFrame({"h3": ["85283473fffffff", "85283477fffffff"], "mean": [0.12, 0.31], "se": [0.02, 0.05]})
table = sdm.keyed_table(df, "h3", "h3", dst=items_dir / "cells.parquet",
                        value_column=["mean", {"column": "se", "uncertainty_type": "se"}])
item = sdm.item_from_table(items_dir / "cells.parquet", block, id="e2e-cod-cells", spatial_key=table["sdm:spatial_key"],
                           value_column=table["value_columns"], bbox=[-122.6, 37.2, -121.8, 37.9],
                           datetime="2019-01-01T00:00:00Z", title="Atlantic cod, density by H3 cell")
coll = sdm.collection("e2e-tables", "Local end-to-end keyed tables", [item], license="CC-BY-4.0", title="E2E tables")
sdm.write_catalog(sdm.catalog("e2e-node", "A local test node"), work / "catalog", {"e2e-tables": (coll, [item])})
print("assets:", {k: (a["href"], a.get("sdm:value_column")) for k, a in item["assets"].items()})
print("validate:", sdm.validate(work / "catalog", advice=False).ok)

me0 = sdm.me(api=API)
print("me before:", {k: me0[k] for k in ("user", "tier", "used_bytes", "quota_bytes", "items", "max_item_bytes")})
dry = sdm.publish(work / "catalog", "hosted", api=API, dry_run=True)
print("dry run:", dry["items"])
out = sdm.publish(work / "catalog", "hosted", api=API)
res = out["items"][0]
print("published:", {k: res[k] for k in ("item_id", "bytes", "used_bytes", "quota_bytes")})
print("links.assets:", res["links"]["assets"])
me1 = sdm.me(api=API)
print("me after:", {k: me1[k] for k in ("used_bytes", "items")})
print("charged:", me1["used_bytes"] - me0["used_bytes"], "= answer bytes:", res["bytes"], "| client estimate:", dry["items"][0]["bytes"])

stored = json.load(urllib.request.urlopen(res["links"]["item"]))
local = (items_dir / "cells.parquet").read_bytes()
urls = {a["href"] for a in stored["assets"].values()}
print("stored assets:", {k: (a["href"].rsplit("/", 1)[-1], a.get("sdm:value_column"), a["file:size"]) for k, a in stored["assets"].items()})
print("one url for both:", len(urls) == 1)
with urllib.request.urlopen(next(iter(urls))) as r:
  got = r.read()
  print("fetch:", r.status, r.headers["content-type"], len(got), "identical:", got == local)
want = "1220" + hashlib.sha256(local).hexdigest()
print("checksums match:", all(a["file:checksum"] == want for a in stored["assets"].values()))
print("counted once:", res["bytes"] < 2 * len(local) + 4000 and res["bytes"] > len(local), f"(file {len(local)} B)")
print("stored item validates:", sdm.validate(stored, advice=False).ok)
