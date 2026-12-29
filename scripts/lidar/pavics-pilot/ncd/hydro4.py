"""Replay the original anchors with additional matched terrain and mapped crossings."""

import struct
import subprocess
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from time import perf_counter

import numpy as np
import rasterio as rio

from context4 import jobs, records
from extract import run
from prepare import scratch, t


def field_grid(i, rows, box, pad):
    x, y, a, b = box
    west, north = x - pad, b + pad
    w, h = a - x + 2 * pad, b - y + 2 * pad
    z = np.full((h, w), np.nan, dtype="f")
    tiles = t.read(t.archive / "plans" / f"{i}.json")["tiles"]
    first = next(d for d in tiles if d["sheet"] == rows[0]["sheet"])
    matches = [
        d
        for d in tiles
        if d["year"] == first["year"] and d["dates"] == first["dates"] and d != first
    ]
    added = 0
    for d in [first, *matches]:
        u, v, m, n = d["grid"]
        left, top = max(west, u), min(north, v)
        nx, ny = min(west + w, u + m) - left, top - max(north - h, v - n)
        if min(nx, ny) <= 0:
            continue
        file = (
            t.archive
            / "products"
            / f"OA-{i:04d}"
            / "tiles"
            / (d["sheet"] + "_bem_chm.tif")
        )
        if not file.exists():
            continue
        with rio.open(file) as src:
            assert (
                src.crs.to_epsg() == 3153
                and src.transform == rio.transform.from_origin(u, v, 1, 1)
                and src.descriptions[0] == "BEM"
            )
            data = src.read(
                1, window=rio.windows.Window(left - u, v - top, nx, ny), masked=True
            ).filled(np.nan)
        target = z[north - top : north - top + ny, left - west : left - west + nx]
        use = np.isfinite(data) & ~np.isfinite(target)
        # Hold the original sheet fixed, including its gaps.
        if d != first:
            use &= ~(
                ((np.arange(nx) + left >= x) & (np.arange(nx) + left < a))[None, :]
                & ((top - np.arange(ny) <= b) & (top - np.arange(ny) > y))[:, None]
            )
            added += int(use.any())
        target[use] = data[use]
    return z, added


def points():
    result = []
    for kind in ["psc", "road", "forest", "fish", "obstacle"]:
        for f in records(kind):
            p = f["properties"]
            if kind == "fish" and (
                not p["SPECIES_CODE"] or p["POINT_TYPE_CODE"] != "Observation"
            ):
                continue
            culvert = (
                (
                    kind == "forest"
                    and p["CROSSING_SITE_STATUS_CODE"] == "ACT"
                    and p["STRUCTURE_TYPE_CLASS_CODE"] == "CUL"
                )
                or (kind == "psc" and p["CURRENT_CROSSING_TYPE_CODE"] == "CBS")
                or (kind == "road" and p["CULVERT_TYPE"] == "Roadway")
            )
            obstacle = kind == "obstacle" or (
                kind == "psc"
                and p["CURRENT_BARRIER_RESULT_CODE"] in ("BARRIER", "POTENTIAL")
            )
            if not (kind == "fish" or culvert or obstacle):
                continue
            assert f["geometry"]["type"] == "Point"
            x, y = t.project(*f["geometry"]["coordinates"][:2])
            result.append(
                (x, y, culvert, 1 if kind == "fish" else 2 if obstacle else 0)
            )
    return result


def burn(z, locations):
    # Test only. Estimate an invert between two low approaches across a raised road.
    # Leave low points, gaps and flat or steep approaches unchanged.
    conditioned = z.copy()
    used = []
    for x, y in locations:
        if any(np.hypot(x - u, y - v) < 10 for u, v in used):
            continue
        options = []
        for angle in np.arange(16) * np.pi / 16:
            for radius in (9, 14, 19):
                d = np.arange(-radius, radius + 1)
                xx = x + np.rint(d * np.cos(angle)).astype(int)
                yy = y + np.rint(d * np.sin(angle)).astype(int)
                if (
                    xx.min() < 0
                    or yy.min() < 0
                    or xx.max() >= z.shape[1]
                    or yy.max() >= z.shape[0]
                ):
                    continue
                p = z[yy, xx]
                if not np.isfinite(p).all() or abs(p[0] - p[-1]) > radius * 0.25:
                    continue
                grade = np.linspace(p[0], p[-1], len(p))
                excess = p - grade
                if (
                    min(
                        p[radius - 2 : radius + 3].max() - max(p[0], p[-1]),
                        excess.max(),
                    )
                    < 0.25
                    or excess.max() > 4
                ):
                    continue
                options.append((max(p[0], p[-1]), xx, yy, grade))
        if options:
            _, xx, yy, grade = min(options, key=lambda q: q[0])
            conditioned[yy, xx] = np.minimum(conditioned[yy, xx], grade)
            used.append((x, y))
    return conditioned, len(used)


def route(s, z, west, north, rows):
    h, w = z.shape
    assert w * h <= 32000000
    with (s / "grid").open("wb") as f:
        f.write(struct.pack("<IIdd", w, h, west, north))
        z.astype("<f4", copy=False).tofile(f)
    subprocess.run(
        ["./flowcore", s / "grid", s / "flow"], check=True, stdout=subprocess.DEVNULL
    )
    out = [{"row": int(north - p["y"]), "col": int(p["x"] - west)} for p in rows]
    assert all(
        0 <= p["col"] < w and 0 <= p["row"] < h and np.isfinite(z[p["row"], p["col"]])
        for p in out
    )
    run(s, w, h, out)
    return out


def topography(z, rows):
    # Eight azimuths at two scales. Wetness uses a local 5 m finite-difference slope.
    y = np.array([r["row"] for r in rows])
    x = np.array([r["col"] for r in rows])
    centre = z[y, x]
    rays = []
    for dx, dy in [
        (1, 0),
        (1, 1),
        (0, 1),
        (-1, 1),
        (-1, 0),
        (-1, -1),
        (0, -1),
        (1, -1),
    ]:
        angles = []
        for d in (1, 2, 3, 5, 8, 12, 18, 25, 35, 50):
            dz = z[y + d * dy, x + d * dx] - centre
            angles.append(np.arctan2(dz, d * np.hypot(dx, dy)))
        rays.append(angles)
    arr = np.array(rays)
    out = {}
    for count, m in [(5, "8"), (10, "50")]:
        obs = arr[:, :count, :]
        full = np.isfinite(obs).all(axis=(0, 1))
        out["open" + m] = np.where(
            full, 90 - np.degrees(obs.max(axis=1).mean(axis=0)), np.nan
        )
        out["negative" + m] = np.where(
            full, 90 + np.degrees(obs.min(axis=1).mean(axis=0)), np.nan
        )
    rise = np.hypot(z[y, x + 5] - z[y, x - 5], z[y + 5, x] - z[y - 5, x]) / 10
    out["twi"] = np.log(np.array([r["cells"] for r in rows]) / np.maximum(0.005, rise))
    return [
        {k: float(v[j]) if np.isfinite(v[j]) else None for k, v in out.items()}
        for j in range(len(rows))
    ]


def task(job):
    key, i, box, pad, rows = job
    start = perf_counter()
    if "-" in key:
        z, added = field_grid(i, rows, box, pad)
    else:
        z, _, _, added = t.load(i, pad)
    west, north = box[0] - pad, box[3] + pad
    h, w = z.shape
    assert (w, h) == (box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad)
    marks = np.zeros((h, w), dtype="u1")
    yy, xx = np.mgrid[-20:21, -20:21]
    disk = xx**2 + yy**2 <= 400
    locations = []
    for x, y, culvert, flag in MARKERS:
        u, v = int(np.floor(x - west)), int(np.floor(north - y))
        if not (0 <= u < w and 0 <= v < h and np.isfinite(z[v, u])):
            continue
        if culvert:
            locations.append((u, v))
        if flag:
            a, b = v + yy[disk], u + xx[disk]
            good = (a >= 0) & (a < h) & (b >= 0) & (b < w)
            marks[a[good], b[good]] |= flag
    loaded = perf_counter()
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        s = Path(tmp)
        marks.tofile(s / "marks")
        raw = route(s, z, west, north, rows)
        routed = perf_counter()
        openness = topography(z, raw)
        sampled = perf_counter()
        corrected, used = burn(z, locations) if locations else (z, 0)
        linked = route(s, corrected, west, north, rows) if used else raw
        end = perf_counter()
    result = {
        "key": key,
        "added": added,
        "n": len(rows),
        "culverts": len(locations),
        "burns": used,
        "load": loaded - start,
        "route": routed - loaded,
        "openness": sampled - routed,
        "condition": end - sampled,
    }
    entries = [
        {
            "id": p.get("STREAM_SAMPLE_SITE_ID", p.get("k")),
            "site": i,
            "wide": a,
            "linked": b,
            "terrain": o,
        }
        for p, a, b, o in zip(rows, raw, linked, openness, strict=True)
    ]
    t.save(Path(f"routed/{key}.json"), {"summary": result, "rows": entries})
    print(key, len(rows), used, round(end - start, 2), flush=True)
    return result


def setup():
    global MARKERS
    MARKERS = points()


if __name__ == "__main__":
    Path("routed").mkdir(exist_ok=False)
    work = list(jobs())
    result = {}
    for name, subset in [("core", work[:26]), ("field", work[26:])]:
        start = perf_counter()
        with ProcessPoolExecutor(3, initializer=setup) as pool:
            values = list(pool.map(task, subset))
        result[name] = {
            "wall": perf_counter() - start,
            **{
                col: sum(r[col] for r in values)
                for col in (
                    "n",
                    "added",
                    "culverts",
                    "burns",
                    "load",
                    "route",
                    "openness",
                    "condition",
                )
            },
        }
        print(result[name], flush=True)
        t.save(Path("routing4.json"), result)
