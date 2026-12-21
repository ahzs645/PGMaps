"""Time the plot inventory over an operating area with a bounded SAM review queue.

Use a BC Albers WKT polygon and classified EPSG:3157 LAZs for a compact
pilot block. The raster step allocates the entire bounding box. Outputs use
local per-core IDs. Whole-tree stitching is a separate step.
"""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from functools import partial
from pathlib import Path
from time import perf_counter as timer

import laspy
import numpy as np
import shapely as sh
from pyproj import Transformer

POINT = np.dtype(
    [("x", "i4"), ("y", "i4"), ("z", "i4"), ("id", "u4"), ("own", "?"), ("ground", "?")]
)
CORE = 100
MARGIN = 20


def dump(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False))


def polygon(work):
    return sh.from_wkt((work / "bounds.wkt").read_text())


def read_source(item, work):
    t = timer()
    i, f = item
    area = polygon(work)
    buffered = area.buffer(MARGIN)
    sh.prepare(buffered)
    sh.prepare(area)
    x0, y0, x1, y1 = buffered.bounds
    offset = 0
    keep = own = 0
    folder = work / ("source" + str(i))
    folder.mkdir()
    with laspy.open(f, laz_backend=laspy.LazBackend.LazrsParallel) as src:
        code = src.header.parse_crs()
        if code is None:
            raise ValueError("Missing EPSG:3157 source CRS")
        horizontal = code.sub_crs_list[0] if code.is_compound else code
        if horizontal.to_epsg() != 3157:
            raise ValueError("Expected EPSG:3157")
        if src.header.point_count > 2**32:
            raise ValueError("Point index must fit in uint32")
        for q in src.chunk_iterator(1000000):
            x = np.asarray(q.x)
            y = np.asarray(q.y)
            sel = np.flatnonzero((x >= x0) & (x <= x1) & (y >= y0) & (y <= y1))
            cls = np.asarray(q.classification)[sel]
            good = ~np.asarray(q.withheld)[sel].astype(bool) & (cls != 7) & (cls != 18)
            sel = sel[good & sh.contains_xy(buffered, x[sel], y[sel])]
            if len(sel):
                a = np.empty(len(sel), dtype=POINT)
                for key, raw in [("x", x), ("y", y), ("z", np.asarray(q.z))]:
                    a[key] = np.rint(100 * raw[sel]).astype("i4")
                a["id"] = sel + offset
                a["own"] = sh.contains_xy(area, x[sel], y[sel])
                a["ground"] = np.asarray(q.classification)[sel] == 2
                keep += len(a)
                own += int(a["own"].sum())
                a.tofile(folder / (str(offset) + ".bin"))
            offset += len(q)
        if offset != src.header.point_count:
            raise ValueError("Incomplete LAZ read")
    return {
        "filename": f.name,
        "bytes": f.stat().st_size,
        "source": offset,
        "kept": keep,
        "inside": own,
        "seconds": timer() - t,
    }


def stage(area, files, work):
    t = timer()
    orig = sh.from_wkt(area.read_text())
    if (
        orig.geom_type not in ("Polygon", "MultiPolygon")
        or not orig.is_valid
        or orig.is_empty
    ):
        raise ValueError("Invalid operating area")
    p = sh.transform(
        orig,
        Transformer.from_crs(3005, 3157, always_xy=True).transform,
        interleaved=False,
    )
    work.mkdir(exist_ok=False)
    (work / "bounds.wkt").write_text(p.wkt)
    with ThreadPoolExecutor(min(2, len(files))) as pool:
        rows = list(pool.map(partial(read_source, work=work), enumerate(files)))
    d = {
        "ha": orig.area / 10000,
        "utm_ha": p.area / 10000,
        "decode_s": timer() - t,
        "sources": rows,
    }
    dump(work / "stage.json", d)
    print(d, flush=True)


GRID = np.dtype(
    [("x", "i4"), ("y", "i4"), ("h", "i2"), ("id", "u4"), ("src", "u1"), ("own", "?")]
)


def raster(folder, name, data, west, south):
    import rasterio
    from rasterio.transform import from_origin

    pixels = data.T[::-1].astype("f4")
    with rasterio.open(
        folder / (name + ".tif"),
        "w",
        driver="GTiff",
        width=len(data),
        height=data.shape[1],
        count=1,
        dtype="float32",
        crs="EPSG:3157",
        transform=from_origin(west, south + data.shape[1] * 0.5, 0.5, 0.5),
        nodata=-9999,
        compress="zstd",
        predictor=3,
        tiled=True,
    ) as ds:
        ds.write(np.where(np.isfinite(pixels), pixels, -9999), 1)


def normalize(work):
    t = timer()
    from scipy import ndimage

    p = polygon(work)
    west, south, east, north = p.buffer(MARGIN + 1).bounds
    origin = np.floor([west, south]).astype(int)
    size = tuple(np.ceil((np.array([east, north]) - origin) * 2).astype(int))
    minx, miny = origin * 100
    files = sorted(work.glob("source*/*.bin"))
    dtm = np.full(size, np.inf, dtype="f4")
    counts = np.zeros(size, dtype="i4")
    tops = np.full(size, -np.inf, dtype="f4")

    def cell(a):
        return (a["x"] - minx) // 50, (a["y"] - miny) // 50

    for file in files:
        a = np.fromfile(file, dtype=POINT)
        g = a[a["ground"]]
        np.minimum.at(dtm, cell(g), g["z"] / 100.0)
        np.add.at(counts, cell(a), a["own"].astype("i4"))
    if not np.isfinite(dtm).any():
        raise ValueError("No ground samples")
    index = ndimage.distance_transform_edt(
        ~np.isfinite(dtm), return_distances=False, return_indices=True
    )
    dtm = ndimage.gaussian_filter(dtm[tuple(index)], 1)
    del index
    terrain = timer() - t
    dest = work / "bins"
    dest.mkdir()
    for file in files:
        a = np.fromfile(file, dtype=POINT)
        coords = [(a["x"] - minx) / 50.0 - 0.5, (a["y"] - miny) / 50.0 - 0.5]
        z = ndimage.map_coordinates(dtm, coords, order=1, mode="nearest")
        h = a["z"] - np.rint(z * 100).astype("i4")
        h[a["ground"]] = 0
        if np.max(np.abs(h), initial=0) > 32767:
            raise ValueError("Out-of-range normalized height")
        np.maximum.at(tops, cell(a), h / 100.0)
        b = np.empty(len(a), GRID)
        for name in ["x", "y", "id", "own"]:
            b[name] = a[name]
        b["h"] = h
        b["src"] = int(file.parent.name[6:])
        key = (b["x"] // (CORE * 100)).astype("i8") * 1000000 + b["y"] // (CORE * 100)
        ix = np.argsort(key, kind="stable")
        keys, start = np.unique(key[ix], return_index=True)
        for k, group in zip(keys, np.split(ix, start[1:]), strict=True):
            with (dest / f"{k // 1000000}_{k % 1000000}.bin").open("ab") as dst:
                b[group].tofile(dst)
    normalized = timer() - t - terrain
    use = counts > 0
    raster(work, "terrain", np.where(use, dtm, np.nan), *origin)
    raster(work, "canopy", np.where(use, np.maximum(0, tops), np.nan), *origin)
    cells = []
    for file in sorted(dest.glob("*.bin")):
        a = np.memmap(file, dtype=GRID, mode="r")
        if not a["own"].any():
            continue
        u, v = [int(q) for q in file.stem.split("_")]
        cells.append(
            {
                "i": u,
                "j": v,
                "n": int(a["own"].sum()),
                "ha": p.intersection(
                    sh.box(u * CORE, v * CORE, (u + 1) * CORE, (v + 1) * CORE)
                ).area
                / 10000,
            }
        )
    meta = {
        "terrain_s": terrain,
        "normalize_s": normalized,
        "rasters_s": timer() - t - terrain - normalized,
        "total_s": timer() - t,
        "returns": int(counts.sum()),
        "cells": cells,
    }
    if sum(row["n"] for row in cells) != int(counts.sum()):
        raise ValueError("Core count mismatch")
    dump(work / "normalized.json", meta)
    print({k: v if k != "cells" else len(v) for k, v in meta.items()}, flush=True)


def block_data(work, row):
    i, j = row["i"], row["j"]
    low = np.array([i * CORE - MARGIN, j * CORE - MARGIN]) * 100
    high = low + (CORE + 2 * MARGIN) * 100
    batches = []
    for u in range(i - 1, i + 2):
        for v in range(j - 1, j + 2):
            path = work / "bins" / f"{u}_{v}.bin"
            if not path.is_file():
                continue
            a = np.memmap(path, dtype=GRID, mode="r")
            good = (
                (a["x"] >= low[0])
                & (a["x"] < high[0])
                & (a["y"] >= low[1])
                & (a["y"] < high[1])
            )
            b = a[good].copy()
            if (u, v) != (i, j):
                b["own"] = False
            batches.append(b)
    data = np.concatenate(batches)
    own = data["own"]
    xyz = np.c_[data["x"] - low[0], data["y"] - low[1], data["h"]] / 100.0
    if int(own.sum()) != row["n"]:
        raise ValueError("Ownership mismatch")
    return xyz, own, data["src"][own], data["id"][own]


def cpu_one(row, work, mode, budget):
    from selective_crown_review import candidates
    from selective_inventory import _PlotIndex, inventory

    t = timer()
    xyz, own, src, offset = block_data(work, row)
    side = CORE + 2 * MARGIN
    loaded = timer()
    idx = _PlotIndex(xyz, side)
    if mode == "grid":
        primary = idx.grid(xyz, side)[0]
    else:
        # The control scans the entire plot per column, as before indexing.
        cpu, records, _ = inventory(xyz, side, _index=idx if mode == "review" else None)
        primary = cpu["stable"]
    basic = timer()
    stage = work / mode
    path = stage / f"{row['i']}_{row['j']}.npz"
    choices = []
    alerts = []
    fields = {"src": src, "offset": offset, "primary": primary[own]}
    if mode == "review":
        alerts, regions = candidates(xyz, side, cpu, records, budget, idx, eligible=own)
        choices = [a for a in alerts if a["selected"]]
        fields.update(
            cpu_review=np.where(
                np.isin(regions[own], [r["id"] for r in choices]),
                regions[own],
                fields["primary"],
            )
        )
    reviewed = timer()
    np.savez_compressed(path, **fields)
    exported = timer()
    if choices:
        np.savez_compressed(
            work / "queue" / path.name,
            stable=primary,
            cpu_columns=regions,
            review=json.dumps(choices),
        )
    end = timer()
    return dict(
        **row,
        buffered=len(xyz),
        load=loaded - t,
        grid=basic - loaded,
        scan=reviewed - basic,
        write=exported - reviewed,
        cache=end - exported,
        alerts=len(alerts),
        selected=len(choices),
        bytes=path.stat().st_size,
        total=end - t,
    )


def cpu_batch(work, mode, budget=4, workers=4):
    tasks = json.loads((work / "normalized.json").read_text())["cells"]
    target = work / mode
    target.mkdir()
    if mode == "review":
        (work / "queue").mkdir()
    t = timer()
    stats = []
    with ProcessPoolExecutor(workers) as pool:
        for r in pool.map(
            partial(cpu_one, work=work, mode=mode, budget=budget),
            sorted(tasks, key=lambda k: -k["n"]),
        ):
            stats.append(r)
            print(
                mode,
                len(stats),
                r["n"],
                r["alerts"],
                r["selected"],
                round(r["total"], 2),
                flush=True,
            )
    meta = {
        "elapsed": timer() - t,
        "workers": workers,
        "budget": budget,
        "blocks": stats,
    }
    dump(work / (mode + ".json"), meta)
    print(mode, meta["elapsed"], flush=True)


def section_tasks(rows, fraction):
    """Within the flagged cores, spend the model budget on the most alerts first."""
    if not 0 < fraction <= 1:
        raise ValueError("Expected a fraction in (0, 1]")
    tasks = [r for r in rows if r["selected"]]
    if fraction == 1:
        return tasks
    tasks.sort(key=lambda r: (-r["alerts"], r["i"], r["j"]))
    return tasks[: int(np.ceil(len(tasks) * fraction))]


def section_batch(work, weights, fraction=1.0):
    t = timer()
    from section_sam import SectionModel, segment_sections

    tasks = section_tasks(
        json.loads((work / "review.json").read_text())["blocks"], fraction
    )
    target = work / "sections"
    target.mkdir()
    model = SectionModel(weights) if tasks else None
    start = timer()
    stats = []
    for row in tasks:
        t0 = timer()
        file = f"{row['i']}_{row['j']}.npz"
        xyz, own, src, offset = block_data(work, row)
        with np.load(work / "queue" / file) as q:
            cache = dict(q)
        pre = timer()
        labels, reviews, metrics = segment_sections(
            xyz, CORE + 2 * MARGIN, cache, model, clicks_only=True
        )
        infer = timer()
        suggested = labels["clicks"][own]
        changed = int((suggested != cache["stable"][own]).sum())
        dest = target / file
        np.savez_compressed(dest, suggested=suggested, review=json.dumps(reviews))
        r = dict(
            i=row["i"],
            j=row["j"],
            ha=row["ha"],
            n=row["n"],
            selected=row["selected"],
            changed=changed,
            accepted=sum(a["clicks"]["accepted"] for a in reviews if not a["skipped"]),
            load=pre - t0,
            write=timer() - infer,
            total=timer() - t0,
            bytes=dest.stat().st_size,
            **metrics,
        )
        stats.append(r)
        print(
            "sam",
            len(stats),
            file,
            r["selected"],
            r["accepted"],
            r["changed"],
            round(r["total"], 3),
            flush=True,
        )
        del cache, xyz, labels, src, offset, own
    results = {
        "fraction": fraction,
        "elapsed": timer() - t,
        "load_model_s": start - t,
        "blocks": stats,
    }
    dump(work / "sections.json", results)
    print("finished", results["elapsed"], flush=True)


def validate(work):
    # Every retained in-boundary return must be emitted in one core.
    stage_info = json.loads((work / "stage.json").read_text())
    rows = json.loads((work / "review.json").read_text())["blocks"]
    seen = [np.zeros(r["source"], dtype=bool) for r in stage_info["sources"]]
    modes = ["grid"]
    if (work / "primary").exists():
        modes.append("primary")
    review_keys = set()
    if (work / "sections").exists():
        report = json.loads((work / "sections.json").read_text())
        review_keys = {
            (r["i"], r["j"]) for r in section_tasks(rows, report.get("fraction", 1))
        }
        if review_keys != {(r["i"], r["j"]) for r in report["blocks"]} or len(
            review_keys
        ) != len(report["blocks"]):
            raise AssertionError("Incomplete model queue")
    total = changed = 0
    for r in rows:
        file = f"{r['i']}_{r['j']}.npz"
        with np.load(work / "review" / file) as f:
            primary = f["primary"]
            src = f["src"]
            offset = f["offset"]
            cpu = f["cpu_review"]
        if len(primary) != r["n"] or cpu.shape != primary.shape:
            raise AssertionError(file)
        for m in modes:
            with np.load(work / m / file) as z:
                for k, a in [("primary", primary), ("src", src), ("offset", offset)]:
                    np.testing.assert_equal(z[k], a)
        for s in np.unique(src):
            indices = offset[src == s]
            if len(np.unique(indices)) != len(indices) or np.any(seen[s][indices]):
                raise AssertionError("Duplicate source return")
            seen[s][indices] = True
        if (r["i"], r["j"]) in review_keys:
            with np.load(work / "sections" / file) as f:
                labels = f["suggested"]
                if labels.shape != primary.shape:
                    raise AssertionError(file)
                changed += int((labels != primary).sum())
        total += len(primary)
    for v, source in zip(seen, stage_info["sources"], strict=True):
        if v.sum() != source["inside"]:
            raise AssertionError("Missing returns")
    # Equal counts alone would miss a substituted margin point.
    for path in work.glob("source*/*.bin"):
        staged = np.memmap(path, dtype=POINT, mode="r")
        mask = seen[int(path.parent.name[6:])][staged["id"]]
        if not np.array_equal(mask, staged["own"]):
            raise AssertionError("Source point outside operating area or omitted")
    dump(
        work / "checked.json",
        {"returns": total, "unique": total, "changed": changed, "cores": len(rows)},
    )


def timing_summary(work):
    """Compute comparable local processing times, excluding the extra control and audit."""

    def result(stage):
        return json.loads((work / (stage + ".json")).read_text())

    common = result("stage")["decode_s"] + result("normalized")["total_s"]
    base = result("grid")["elapsed"]
    review = result("review")["elapsed"]
    summary = {
        "local_base_s": common + base,
        "local_cpu_review_s": common + review,
        "added_cpu_s": review - base,
    }
    if (work / "sections.json").exists():
        model = result("sections")
        summary.update(
            local_with_sam_s=common + review + model["elapsed"],
            added_sam_s=model["elapsed"],
            sam_cores=len(model["blocks"]),
        )
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("area", type=Path, help="BC Albers WKT operating area")
    parser.add_argument("work", type=Path, help="New directory for run outputs")
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--sam", type=Path)
    parser.add_argument(
        "--control",
        action="store_true",
        help="Also time the earlier full-scan candidate search",
    )
    parser.add_argument(
        "--sam-fraction",
        type=float,
        default=1.0,
        help="Share of flagged cores for two-view SAM, rounded up",
    )
    args = parser.parse_args()
    if not 0 < args.sam_fraction <= 1 or (args.sam_fraction != 1 and not args.sam):
        parser.error("Specify --sam with a fraction in (0, 1]")
    if len(args.files) > 255 or len({p.resolve() for p in args.files}) != len(
        args.files
    ):
        parser.error("Supply 1 to 255 distinct LAZ files")
    if args.workers < 1:
        parser.error("Positive worker count required")
    stage(args.area, args.files, args.work)
    normalize(args.work)
    for mode in ("grid", "primary", "review") if args.control else ("grid", "review"):
        cpu_batch(args.work, mode, workers=args.workers)
    if args.sam:
        section_batch(args.work, args.sam, args.sam_fraction)
    start = timer()
    validate(args.work)
    audit_time = timer() - start
    summary = timing_summary(args.work)
    summary["separate_audit_s"] = audit_time
    dump(args.work / "timing.json", summary)
    print(json.dumps(summary, indent=2))
