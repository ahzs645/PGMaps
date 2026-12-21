from pathlib import Path as P
from collections import Counter
import json
import csv
import gzip
import shutil
import zipfile


def read(p):
    return json.loads(p.read_bytes())


def write(p, v):
    p.write_text(json.dumps(v, separators=(",", ":"), allow_nan=False))


wk = P("products")
d = P("review")
d.mkdir(exist_ok=True)
allroads = []
allscreen = []
allstreams = []
for src in sorted(wk.glob("*/summary.json")):
    r = read(src)
    p = src.parent
    name = r["name"]
    i = r["id"]
    for fn, dst in [
        ("crossings.geojson", allroads),
        ("screen-flat.geojson", allscreen),
        ("streams-1ha.geojson.gz", allstreams),
    ]:
        data = (
            json.loads(gzip.decompress((p / fn).read_bytes()))
            if fn.endswith("gz")
            else read(p / fn)
        )
        for n, f in enumerate(data["features"], 1):
            a = f["properties"]
            a.update(area_id=i, area_name=name, review_id=f"{i}-{n:04}")
            if dst is allroads:
                a["tier"] = (
                    1 if a["fwa20"] and not a["limited"] else 2 if a["fwa20"] else 3
                )
                a["longitude"], a["latitude"] = f["geometry"]["coordinates"]
            dst.append(f)
print("feature counts", len(allroads), len(allscreen), len(allstreams))
allroads.sort(key=lambda f: (f["properties"]["tier"], -f["properties"]["ha"]))
first = [f for f in allroads if f["properties"]["tier"] == 1]
for name, features in [
    ("01-first-review", first),
    ("02-crossings", allroads),
    ("03-mapped-widths", allscreen),
    ("04-terrain-1ha", allstreams),
]:
    f = d / (name + ".geojson")
    write(f, dict(type="FeatureCollection", features=features))
    assert len(read(f)["features"]) == len(features)
    if name.startswith(("01", "02", "03")):
        with (d / (name + ".csv")).open("w", newline="") as out:
            cols = list(dict.fromkeys(k for rec in features for k in rec["properties"]))
            w = csv.DictWriter(out, fieldnames=cols)
            w.writeheader()
            w.writerows(rec["properties"] for rec in features)
for f in [P("phase2/sites.csv"), P(__file__).with_name("README.md")]:
    shutil.copy(f, d / f.name)
with zipfile.ZipFile(
    "review-layers.zip", "w", compression=zipfile.ZIP_DEFLATED, compresslevel=5
) as z:
    for f in sorted(d.iterdir()):
        z.write(f, arcname=f.name)
    for f in sorted(wk.glob("*/[dr]*.tif")):
        z.write(f, arcname="rasters/" + f.parent.name + "/" + f.name)
with zipfile.ZipFile("review-layers.zip") as z:
    assert z.testzip() is None
    print("layers", len(z.namelist()), P(z.filename).stat().st_size)
print("tiers", Counter(f["properties"]["tier"] for f in allroads))
print("tier 1 areas", len(set(f["properties"]["area_id"] for f in first)))
print(
    "top 5",
    [(f["properties"]["area_id"], round(f["properties"]["ha"], 1)) for f in first[:5]],
)
print(
    "class counts",
    Counter(f["properties"]["ifFishOrWatershed"] for f in allscreen),
    Counter(f["properties"]["ifNeither"] for f in allscreen),
)
print("source widths", Counter(f["properties"]["source"] for f in allscreen))
print("end", sum(1 for f in wk.glob("*/preview.png")))
