"""Create compact, projected SVG path data and a searchable index for the dev page."""

import csv
import gzip
import json
import shutil
import sys
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform, unary_union

kit, out, assets, catalogue = map(Path, sys.argv[1:])


def read(name):
    return json.loads((out / name).read_text())


def save(name, data):
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    (assets / name).write_bytes(
        gzip.compress(raw, mtime=0) if name.endswith(".gz") else raw
    )


def parts(g):
    if g.is_empty:
        return
    if hasattr(g, "geoms"):
        for a in g.geoms:
            yield from parts(a)
    elif g.geom_type == "Polygon":
        yield g.exterior
        yield from g.interiors
    else:
        yield g


def project(tile):
    x, y, epsg = (515460, 5905530, 3157) if tile else (458000, 5481000, 26910)
    t = Transformer.from_crs(4326, epsg, always_xy=True)

    def xy(u, v, *_):
        e, n = t.transform(u, v)
        return round(e - x, 1), round(y - n, 1)

    return xy


def paths(path, key, site=False):
    res = {}
    for f in json.loads(path.read_text())["features"]:
        p = f["properties"]
        name = p.get(key, "all")
        g = transform(project(site), shape(f["geometry"])).simplify(0.55)
        if g.is_empty:
            continue
        for a in parts(g):
            s = (
                "M"
                + " ".join(f"{x:g},{y:g}" for x, y in a.coords)
                + ("Z" if a.is_ring else "")
            )
            res[name] = res.get(name, "") + s
    return res


def lines(path, classified=False):
    t = Transformer.from_crs(4326, 26910, always_xy=True)
    return [
        transform(t.transform, shape(f["geometry"]))
        for f in json.loads(path.read_text())["features"]
        if not classified
        or f["properties"]
        .get("streamAssessment", {})
        .get("importedClass", "")
        .startswith("S")
    ]


fwa = unary_union(lines(kit / "DK045-public.geojson"))


def coverage(path):
    network = lines(path, True)
    assert len(network) == 7
    total = sum(g.length for g in network)

    def percentage(radius):
        zone = fwa.buffer(radius)
        return round(100 * sum(g.intersection(zone).length for g in network) / total, 1)

    return dict(length=round(total), near15=percentage(15), near25=percentage(25))


sites = {
    r["road"]: [
        dict(chainage=p["stationM"], xy=project(False)(*p["coordinate"]))
        for p in r["crossings"]
    ]
    for r in json.loads((kit / "DK045-crossings.json").read_text())
    if r["scenario"] == "plan"
}
checks = read("checks.json")
for run in checks:
    for group in ("mapped", "native", "corridor"):
        items = run[group] if group != "corridor" else run[group]["contacts"]
        for p in items:
            p["xy"] = project(run["example"] == "marvin")(*p["coordinate"])
obs = read("marvin-sites.json")
for p in obs:
    p["xy"] = project(True)(*p["coordinate"])
result = dict(
    firstSites=sites,
    originalCoverage=coverage(kit / "DK045-plan.geojson"),
    revisedCoverage=coverage(out / "adjusted.geojson"),
    old=paths(kit / "DK045-layers.geojson", "symbol"),
    revised=paths(out / "adjusted-layers.geojson", "symbol"),
    base=paths(kit / "DK045-context.geojson", "kind"),
    retention=paths(out / "adjusted-context.geojson", "kind")["retention"],
    roads=paths(kit / "DK045-roads.geojson", "name"),
    public=paths(kit / "DK045-public.geojson", "kind")["stream"],
    before=read("overlap.json"),
    after=read("revised-overlap.json"),
    diff=paths(out / "revised-reference.geojson", "role"),
    firstDiff=paths(out / "reference.geojson", "role"),
    marvin=paths(out / "marvin-context.geojson", "kind", True),
    routes=paths(out / "marvin-roads.geojson", "name", True),
    channels={
        str(k): paths(out / f"channels-{k}.geojson", "_none", True)["all"]
        for k in [0.5, 1, 2, 5]
    },
    surveys=obs,
    checks=checks,
    meta=read("marvin-info.json"),
)
save("graphics.json.gz", result)
shutil.copy(out / "sheet.png", assets / "dk045.png")
shutil.copy(out / "relief.png", assets / "marvin.png")
rows = []
for r in csv.DictReader(catalogue.open(encoding="utf-8-sig")):
    assert r["Source URL"].startswith("https://")
    rows.append(
        [
            r[k]
            for k in [
                "Map ID",
                "Map type",
                "Map subject",
                "Study area",
                "Author or consultant team",
                "Year",
                "Document or article",
                "Source PDF page",
                "Source URL",
                "Report input class",
                "Report method evidence",
            ]
        ]
    )
assert len(rows) == 1240
save("references.json.gz", rows)
print(result["after"]["areas"][1], result["after"]["ink"])
print({k: list(v.keys()) for k, v in result.items() if type(v) == dict})
