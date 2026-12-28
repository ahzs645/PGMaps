"""Extract the same BEM measurements on the original network and at survey locations."""

import struct
import subprocess
import tempfile
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from time import perf_counter
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
import rasterio as rio
import shapely as sh

from prepare import geometries, lines, manifest, scratch, t

FIELDS = [
    "snap_m",
    "cells",
    "edge",
    "valid",
    "trace_m",
    "deep",
    "shallow",
    "run",
    "slope",
    "relief3",
    "relief5",
    "valley",
    "asymmetry",
    "fish_m",
    "obstacle_m",
    "fwa_m",
    "followed_m",
]


def run(s, w, h, rows):
    if not rows:
        return 0
    anchors = np.array([r["row"] * w + r["col"] for r in rows], dtype="<u4")
    assert anchors.max() < w * h
    anchors.tofile(s / "anchors")
    result = subprocess.run(
        ["./sections", s], capture_output=True, check=True, text=True
    )
    data = result.stdout.splitlines()
    assert len(data) == len(rows)
    for row, line in zip(rows, data):
        row.update(zip(FIELDS, map(float, line.split()), strict=True))
    return float(result.stderr)


def process(i):
    start = perf_counter()
    info = t.read(Path(f"prep/{i}.json"))
    w, h, x, y = info["grid"]
    s = scratch / str(i)
    marks = np.zeros((h, w), dtype="uint8")
    ok = np.load(s / "valid.npy")
    gt = rio.transform.from_origin(x + 1000, y - 1000, 1, 1)
    marks[1000:-1000, 1000:-1000] = 4 * t.raster(i, gt, ok)
    dy, dx = np.mgrid[-20:21, -20:21]
    disk = dx**2 + dy**2 <= 400
    for p in info["observations"]:
        fish = (
            p["kind"] == "fish"
            and p.get("POINT_TYPE_CODE") == "Observation"
            and p.get("SPECIES_CODE")
        )
        barrier = p["kind"] == "obstacles" or p.get("BARRIER_RESULT_CODE") in (
            "BARRIER",
            "POTENTIAL",
        )
        if not (fish or barrier):
            continue
        a, b = p["row"] + dy[disk], p["col"] + dx[disk]
        inside = (a >= 0) & (a < h) & (b >= 0) & (b < w)
        marks[a[inside], b[inside]] |= 1 if fish else 2
    marks.tofile(s / "marks")
    seg = geometries(lines(i))
    # An actual vertex keeps the anchor on known terrain even across data holes.
    rows = []
    for k, line in enumerate(seg):
        coords = sh.get_coordinates(line)
        pt = line.interpolate(0.5, normalized=True)
        u, v = coords[
            np.argmin((coords[:, 0] - pt.x) ** 2 + (coords[:, 1] - pt.y) ** 2)
        ]
        rows.append(
            {
                "site": i,
                "k": k,
                "x": u,
                "y": v,
                "row": int(y - v),
                "col": int(u - x),
                "segment_m": round(line.length, 2),
            }
        )
    native = run(s, w, h, rows)
    t.save(Path(f"features/{i}.json"), rows)
    return {
        "site": i,
        "n": len(rows),
        "native": native,
        "elapsed": perf_counter() - start,
    }


def watersheds(rows):
    cache = Path("survey/watersheds.json")
    if not cache.exists():
        ids = ",".join(str(p["STREAM_SAMPLE_SITE_ID"]) for p in rows)
        params = {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeName": "WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP",
            "outputFormat": "application/json",
            "propertyName": "STREAM_SAMPLE_SITE_ID,NEW_WATERSHED_CODE,TRIMMED_WATERSHED_CODE",
            "CQL_FILTER": f"STREAM_SAMPLE_SITE_ID IN ({ids})",
        }
        with urlopen(
            "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params), timeout=50
        ) as f:
            cache.write_bytes(f.read())
    lookup = {
        p["properties"]["STREAM_SAMPLE_SITE_ID"]: p["properties"]
        for p in t.read(cache)["features"]
    }
    for p in rows:
        meta = lookup[p["STREAM_SAMPLE_SITE_ID"]]
        p["watershed"] = (
            meta["TRIMMED_WATERSHED_CODE"] or meta["NEW_WATERSHED_CODE"] or ""
        )


def field(group):
    p = group[0]
    i = p["site"]
    x, y, w, h = p["grid"]
    tile = (
        t.archive / "products" / f"OA-{i:04d}" / "tiles" / (p["sheet"] + "_bem_chm.tif")
    )
    with rio.open(tile) as src:
        assert src.descriptions[0] == "BEM" and src.crs.to_epsg() == 3153
        assert (src.width, src.height, src.transform) == (
            w,
            h,
            rio.transform.from_origin(x, y, 1, 1),
        )
        z = src.read(1, masked=True).filled(np.nan)
    valid = []
    for r in group:
        r["row"], r["col"] = int(y - r["y"]), int(r["x"] - x)
        if (
            0 <= r["row"] < h
            and 0 <= r["col"] < w
            and np.isfinite(z[r["row"], r["col"]])
        ):
            valid.append(r)
    if valid:
        with tempfile.TemporaryDirectory(dir=scratch) as tmp:
            s = Path(tmp)
            with (s / "grid").open("wb") as f:
                f.write(struct.pack("<IIdd", w, h, x, y))
                z.astype("<f4", copy=False).tofile(f)
            subprocess.run(
                ["./flowcore", s / "grid", s / "flow"],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            run(s, w, h, valid)
    return group


if __name__ == "__main__":
    Path("features").mkdir(exist_ok=True)
    start = perf_counter()
    with ProcessPoolExecutor(3) as pool:
        timings = list(pool.map(process, manifest))
    summary = {
        "core_wall": perf_counter() - start,
        "native_summed": sum(r["native"] for r in timings),
        "per_site": timings,
    }
    t.save(Path("extraction.json"), summary)
    print("Core", summary["core_wall"], summary["native_summed"], flush=True)
    rows = t.read(Path("regional-fiss.json"))
    watersheds(rows)
    groups = defaultdict(list)
    for p in rows:
        groups[p["site"], p["sheet"]].append(p)
    start = perf_counter()
    with ProcessPoolExecutor(3) as pool:
        out = [r for group in pool.map(field, groups.values()) for r in group]
    summary.update(field_wall=perf_counter() - start, sheets=len(groups))
    t.save(Path("extraction.json"), summary)
    t.save(Path("features/history.json"), out)
    print(
        "Field",
        len(groups),
        len(out),
        sum("cells" in r for r in out),
        summary["field_wall"],
    )
