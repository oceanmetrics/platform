# the refusals, from stacsdm4py against the local Worker (docs/local-e2e.md)
import copy, json, os, shutil
from pathlib import Path

import stacsdm4py as sdm

API = os.environ.get("E2E_API", "http://127.0.0.1:8799/v1")
work = Path(os.environ["E2E"]) / "py-neg"
shutil.rmtree(work, ignore_errors=True)
good = Path(os.environ["E2E"]) / "py" / "catalog"


def show(what, fn):
  try:
    out = fn()
    print(f"{what}: NO ERROR", out if isinstance(out, dict) and len(str(out)) < 300 else "")
    return None
  except Exception as e:  # noqa: BLE001
    print(f"{what}: {type(e).__name__} status={getattr(e, 'status', '-')} error={getattr(e, 'error', '-')}")
    print("  message:", " ".join(str(e).split())[:300])
    return e


# 1. an invalid Item: the client stops it; with validate_first=False the server answers 422 with pointers
bad = work / "invalid"
shutil.copytree(good, bad)
path = bad / "e2e-tables" / "items" / "e2e-cod-cells.json"
doc = json.loads(path.read_text())
doc["id"] = "e2e-invalid-py"
doc["properties"]["sdm:response_type"] = "likelihood"
doc["assets"]["data_se"]["sdm:uncertainty_type"] = "stderr"
path.write_text(json.dumps(doc))
show("invalid, client", lambda: sdm.publish(bad, "hosted", api=API))
e = show("invalid, server", lambda: sdm.publish(bad, "hosted", api=API, validate_first=False))
print("  errors:", getattr(e, "errors", None))

# 2. over the quota: the client's own check (a 15 MB COG, the one the R run made)
big_src = Path(os.environ["E2E"]) / "r-neg" / "src" / "e2e-big.tif"
if big_src.is_file():
  big = work / "big" / "e2e-big-py" / "items"
  big.mkdir(parents=True)
  shutil.copy(big_src, big / "e2e-big.tif")
  block = sdm.describe("probability", "gam", "Example Marine Institute", taxon=sdm.taxon("Gadus morhua"))
  item = sdm.item_from_raster(big / "e2e-big.tif", block, id="e2e-big-py", datetime="2019-01-01T00:00:00Z")
  coll = sdm.collection("e2e-big-py", "Too big for the free plan", [item], license="CC-BY-4.0")
  sdm.write_catalog(sdm.catalog("e2e-node", "A local test node"), work / "big", {"e2e-big-py": (coll, [item])})
  e = show("quota, client", lambda: sdm.publish(work / "big", "hosted", api=API))
  print("  upgrade_url:", getattr(e, "upgrade_url", None), "| needed:", getattr(e, "needed_bytes", None))

# 3. a wrong token
show("wrong token", lambda: sdm.me(token="omp_" + "x" * 43, api=API))

# 4. unpublish: the bytes come back
me0 = sdm.me(api=API)
out = sdm.unpublish("e2e-tables", "e2e-cod-cells", api=API)
me1 = sdm.me(api=API)
print("unpublish:", out, "| used", me0["used_bytes"], "->", me1["used_bytes"], "| items", me0["items"], "->", me1["items"])
print("  released == difference:", out["released_bytes"] == me0["used_bytes"] - me1["used_bytes"])
show("unpublish again", lambda: sdm.unpublish("e2e-tables", "e2e-cod-cells", api=API))
