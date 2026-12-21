"""Match reviewed BC field comments to LiDARBC 1 m ground tiles. Run on PAVICS."""

import argparse
import json
import re
import shutil
import struct
import subprocess
import tempfile
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from urllib.parse import urlencode, urlparse
from urllib.request import urlopen

import numpy as np
import rasterio as rio
from pyproj import Transformer
from scipy.spatial import cKDTree
from shapely.geometry import Point, shape

from extract import run
from prepare import manifest, scratch, t

INDEX = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/{layer}/query"
CACHE = Path("station_cache")


def nomination(row):
    """Conservative source-specific short list for manual checking before fitting."""
    note = row["comment"].upper()
    if row["date"] < "2003" or re.search(
        r"\?|\b(?:HC|PROBABLE|POTENTIAL NCD|POSSIBLE|BORDERLINE|LIKELY NCD|HYDROLOGICALLY|MAY BE|TURNS TO|DEFAULT)\b",
        note,
    ):
        return None
    codes = set(row["codes"])
    drain = all(
        c in {"NCD", "NON-CLASSIFIED DRAINAGE", "NON CLASSIFIED DRAINAGE"}
        for c in codes
    )
    stream = len(codes) == 1 and re.fullmatch(r"S[1-6]", row["codes"][0])
    if row["src"] == "fiss":
        if drain and re.search(
            r"^SITE CARD: NCD(?: CHANNEL: NCD\b|$)|^CHANNEL: NCD(?:[ .-]|$)|CHANNEL: NON CLASSIFIED DRAINAGE",
            note,
        ):
            return 1
        if stream and re.search(
            r"^CHANNEL: S[1-6](?: CONFIRMED\b| STREAM CLASS\b|[.;,]|$)", note
        ):
            return 0
    if row["src"] == "psc" and row["quality"] == "Y" and row["date"] >= "2010":
        # Includes explicit site statements in recent, longer narratives.
        if drain and (
            re.search(
                r"^(?:DRY )?NCD(?:[.,; -]|$)(?!\s*(?:U/S|UPSTREAM|DOWNSTREAM|D/S))",
                note,
            )
            or (
                row["id"] in {198213, 203632, 204380}
                and re.search("NON[ -]CLASSIFIED DRAINAGE", note)
            )
        ):
            return 1
        if stream and re.search(
            r"^(?:S[1-6] (?:STREAM|CREEK)\b|CONFIRMED S[1-6]$|S[1-6]$|S6, NOT NEEDED TO DEACTIVATE$)",
            note,
        ):
            return 0
    return None


def screen():
    history = t.read(Path("features/history.json"))
    points = history + [r for i in manifest for r in t.read(Path(f"features/{i}.json"))]
    near = cKDTree([(p["x"], p["y"]) for p in points])
    blocked = {"-".join((p["watershed"] or "").split("-")[:3]) for p in history} - {""}
    stations = {r["STREAM_SAMPLE_SITE_ID"] for r in history}
    candidates = []
    for src in ("fiss", "psc", "hab"):
        for r in t.read(Path(f"source/{src}-index.json")):
            target = nomination(r)
            if target is not None:
                x, y = t.project(*r["xy"])
                r.update(
                    target=target, x=x, y=y, distance_m=float(near.query([x, y])[0])
                )
                candidates.append(r)
    kept = []
    seen = set()
    for r in sorted(candidates, key=lambda r: r["date"], reverse=True):
        key = (r["src"], r["id"])
        if (
            (r["src"] == "fiss" and r["id"] in stations)
            or r["distance_m"] <= 5000
            or r["branch"] in blocked
        ):
            r["reason"] = "regional"
        elif key in seen or any(
            (p["x"] - r["x"]) ** 2 + (p["y"] - r["y"]) ** 2 <= 30**2 for p in kept
        ):
            r["reason"] = "repeat"
        else:
            kept.append(r)
            seen.add(key)
    print(
        "nominations",
        len(candidates),
        "retained",
        len(kept),
        Counter(p["target"] for p in kept),
    )
    return candidates, kept


def fetch(url):
    for i in range(3):
        try:
            with urlopen(url, timeout=70) as response:
                return response.read()
        except OSError:
            if i == 2:
                raise
            time.sleep(1 + i)


def match(kept, layer):
    jobs = defaultdict(list)
    for j in range(0, len(kept), 30):
        rows = kept[j : j + 30]
        points = [r["xy"] for r in rows]
        cache = CACHE / (f"index-{j}.json" if layer == 5 else f"large-{j}.json")
        if not cache.exists():
            params = {
                "geometry": json.dumps({"points": points}),
                "geometryType": "esriGeometryMultipoint",
                "inSR": 4326,
                "outSR": 4326,
                "spatialRel": "esriSpatialRelIntersects",
                "where": "1=1",
                "outFields": "maptile,year,spacing,s3Url",
                "returnGeometry": "true",
                "f": "geojson",
            }
            result = json.loads(
                fetch(INDEX.format(layer=layer) + "?" + urlencode(params))
            )
            if "features" not in result or result.get("exceededTransferLimit"):
                raise ValueError(str(result)[:220])
            t.save(cache, {"points": points, "tiles": result["features"]})
        data = t.read(cache)
        assert data["points"] == points
        for r in rows:
            cover = [
                f["properties"]
                for f in data["tiles"]
                if shape(f["geometry"]).covers(Point(r["xy"]))
                and f["properties"]["spacing"] == "1 metre"
            ]
            if not cover:
                r["reason"] = "no_index"
                continue
            a = max(cover, key=lambda b: (b["year"], b["s3Url"]))
            r.update(sheet=a["maptile"], year=a["year"])
            jobs[a["s3Url"]].append(r)
    return jobs


def process(job):
    url, rows = job
    parsed = urlparse(url)
    assert (
        parsed.scheme == "https"
        and parsed.netloc == "nrs.objectstore.gov.bc.ca"
        and parsed.path.startswith("/gdwuts/")
        and parsed.path.endswith(".tif")
    )
    cache = CACHE / Path(parsed.path).with_suffix(".json").name
    ids = [[r["src"], r["oid"]] for r in rows]
    if cache.exists():
        result = t.read(cache)
        assert result["ids"] == ids and result["url"] == url
        return result["rows"]
    start = time.perf_counter()
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        tile = Path(tmp) / "dem.tif"
        for i in range(3):
            try:
                with urlopen(url, timeout=100) as data, tile.open("wb") as f:
                    shutil.copyfileobj(data, f, length=1024 * 1024)
                if (
                    data.headers.get("Content-Length")
                    and int(data.headers["Content-Length"]) != tile.stat().st_size
                ):
                    raise OSError("incomplete tile")
                break
            except OSError:
                if i == 2:
                    raise
                time.sleep(i + 2)
        with rio.open(tile) as src:
            measure(src, rows)
    t.save(
        cache,
        {"ids": ids, "url": url, "rows": rows, "elapsed": time.perf_counter() - start},
    )
    return rows


def measure(src, rows):
    assert (
        src.transform.a == 1
        and src.transform.e == -1
        and src.transform.b == src.transform.d == 0
    )
    assert src.crs.is_projected and src.crs.linear_units == "metre"
    project = Transformer.from_crs(4326, src.crs, always_xy=True)
    groups = defaultdict(list)
    for r in rows:
        a, b = src.index(*project.transform(*r["xy"]))
        if not (0 <= a < src.height and 0 <= b < src.width):
            r["reason"] = "no_ground"
            continue
        r.update(sheet_row=a, sheet_col=b)
        groups[
            (a // 2000, b // 2000) if src.width * src.height > 32_000_000 else None
        ].append(r)
    for key, batch in groups.items():
        window = rio.windows.Window(0, 0, src.width, src.height)
        if key is not None:
            y, x = key
            window = window.intersection(
                rio.windows.Window(x * 2000 - 1000, y * 2000 - 1000, 4000, 4000)
            )
        transform = src.window_transform(window)
        z = src.read(1, window=window, masked=True, out_dtype="float32").filled(np.nan)
        h, w = z.shape
        valid = []
        for r in batch:
            a, b = (
                r["sheet_row"] - int(window.row_off),
                r["sheet_col"] - int(window.col_off),
            )
            if 0 <= a < h and 0 <= b < w and np.isfinite(z[a, b]):
                r.update(row=a, col=b)
                valid.append(r)
            else:
                r["reason"] = "no_ground"
        if valid:
            with tempfile.TemporaryDirectory(dir=scratch) as tmp:
                s = Path(tmp)
                with (s / "grid").open("wb") as f:
                    f.write(struct.pack("<IIdd", w, h, transform.c, transform.f))
                    z.astype("<f4", copy=False).tofile(f)
                subprocess.run(
                    ["./flowcore", s / "grid", s / "flow"],
                    check=True,
                    stdout=subprocess.DEVNULL,
                )
                run(s, w, h, valid)
                for r in valid:
                    if r["valid"] < 8:
                        r["reason"] = "short"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--wide",
        action="store_true",
        help="Try 1:20,000 DEMs for stations without small-sheet support",
    )
    wide = parser.parse_args().wide
    CACHE.mkdir(exist_ok=True)
    start = time.perf_counter()
    if wide:
        candidates = t.read(Path("bc_stations.json"))["rows"]
        kept = [r for r in candidates if r.get("reason") in ("no_index", "no_ground")]
        for r in kept:
            for key in ("reason", "sheet", "year", "sheet_row", "sheet_col"):
                r.pop(key, None)
    else:
        candidates, kept = screen()
    jobs = match(kept, 6 if wide else 5)
    matched = time.perf_counter() - start
    print(
        "tiles",
        len(jobs),
        "stations",
        sum(map(len, jobs.values())),
        "index seconds",
        matched,
    )
    t.save(Path("wide_nominations.json" if wide else "nominations.json"), candidates)
    updates = {}
    with ProcessPoolExecutor(3) as pool:
        for i, rows in enumerate(pool.map(process, jobs.items()), 1):
            for r in rows:
                updates[r["src"], r["oid"]] = r
            if i % 5 == 0 or i == 1:
                print("processed", i, round(time.perf_counter() - start, 2))
    results = [updates.get((r["src"], r["oid"]), r) for r in candidates]
    usable = [r for r in results if "reason" not in r]
    counts = Counter(r.get("reason", "kept") for r in results)
    print(counts, Counter((r["src"], r["date"][:4], r["target"]) for r in usable))
    t.save(
        Path("bc_extended.json" if wide else "bc_stations.json"),
        {
            "rows": results,
            "counts": counts,
            "tiles": len(jobs),
            "index_s": matched,
            "elapsed_s": time.perf_counter() - start,
        },
    )


if __name__ == "__main__":
    main()
