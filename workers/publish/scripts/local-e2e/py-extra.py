# further routes from stacsdm4py against the local Worker: plans, a re-publish, review, the server's 402, a new token
import os
import sys
from pathlib import Path

import stacsdm4py as sdm
pub = sys.modules["stacsdm4py.publish"]

API = os.environ.get("E2E_API", "http://127.0.0.1:8799/v1")
E2E = Path(os.environ["E2E"])
good = E2E / "py" / "catalog"


def show(what, fn):
  try:
    return fn()
  except Exception as e:  # noqa: BLE001
    print(f"{what}: {type(e).__name__} status={getattr(e, 'status', '-')} error={getattr(e, 'error', '-')}")
    print("  message:", " ".join(str(e).split())[:260])
    return e


p = sdm.plans(api=API)
print("plans:", {k: p[k] for k in ("billing", "upgrade_url")}, [(x["plan"], x["quota_bytes"], x["unlimited"], x["for_sale"]) for x in p["plans"]])
a = sdm.publish(good, "hosted", api=API)["items"][0]
b = sdm.publish(good, "hosted", api=API)["items"][0]
print("publish twice: bytes", a["bytes"], b["bytes"], "| used", a["used_bytes"], b["used_bytes"], "| items", sdm.me(api=API)["items"])
r = sdm.request_review("e2e-tables", "e2e-cod-cells", note="ready", api=API)
print("review:", {k: r.get(k) for k in ("status", "item_id", "submitted")}, "| keys", sorted(r))

# the server's 402 as the client reads it: the client's own check is switched off for this one call
big, keep = E2E / "py-neg" / "big", pub.check_quota
pub.check_quota = lambda needs, account: None
e = show("quota, server", lambda: sdm.publish(big, "hosted", api=API))
pub.check_quota = keep
print("  quota_bytes:", getattr(e, "quota_bytes", None), "used_bytes:", getattr(e, "used_bytes", None), "upgrade_url:", getattr(e, "upgrade_url", None))
print("  used after the refusal:", sdm.me(api=API)["used_bytes"])

old = os.environ["STACSDM_TOKEN"]
new = sdm.rotate_token(api=API)
tok = E2E / "token"
tok.write_text(new)
tok.chmod(0o600)
print("rotate: new token shape ok:", new.startswith("omp_") and len(new) == 47 and new != old)
show("old token", lambda: sdm.me(token=old, api=API))
print("new token works:", sdm.me(token=new, api=API)["user"])
