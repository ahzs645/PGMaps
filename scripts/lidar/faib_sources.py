"""Prepare the main region or a separate, fully buffered validation sheet."""

import argparse
import hashlib
import json
import os
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path
from time import perf_counter

import laspy
import numpy as np
import shapefile
from pyproj import Transformer
from shapely.geometry import box, shape, mapping

from process import ANALYSIS_FIELDS, SOURCE_SHA

OUTPUTS = {
    "093G086444": SOURCE_SHA,
    "093G086442": "5332618d296047a1a930a09164eafdaa04a3c5705124981a0a139eafc2bb216f",
    "093B096444": "5bc4670f9c42b32f8878ba893c92c3478f3d9fb02a257709824eec070d7c8505",
    "093B096443": "8e2c05f5699b00537d7027b1c19baeb6cc1b1cb365bd9a5ba003c050c6a0697e",
}
# Seven additional sheets close the ring around 093G086444. The southern
# neighbour (093G086442) doubles as the second output of that pair.
CONTEXT = {
    "093G087333": "ff7a3e0fe3f28e3e5b119c20342dd4e79c31a796ff37a34ce9df90417616329b",
    "093G087331": "5be2a3537b4c54bab01a0974800f1e16a5b3a6857a9e6dad78414418b69af316",
    "093G086443": "af2cbe8dbe1eacee1cb6d1fcf91d8b49464a33561bd5111972612c1743565904",
    "093G097111": "163dcab0bc077cd1fb4375e1d10467852def6c08654e8bd7b016486350c76bbd",
    "093G086441": "a9344cef4a424f0ff92597f64961b4f39721f2c599f147e6736bac6d9b4f2179",
    "093G096222": "75e696b882ba452bbdf3cfcab59e49fa3cc59dd8f597e729f87399564e7b88af",
    "093G096221": "b782a020f84b060376f8fddf24e2acf7c5292f7f8ec70b611c8324deae53b10a",
}
SOURCES = {**OUTPUTS, **CONTEXT}
SOUTH = "093B096442"
ADDITIONAL = {
    "093B096423": "a5b37c21135250b000a638c3267d2b9e841a660f53e5c54e8389c93885eddc47",
    "093B096441": "cc322b578b85637cf767cb76beed9abe36524c055dcff4e117c1b5f2ef4d6eb9",
    "093B097313": "891257730266851b24ac65809437aae65f7ab8841d1b1bc2c5766df4478282cf",
    "093B096442": "694ca7544816b063b9c2fe415f5448bd2d2dbebcb2b9eb41a55e52c35292e539",
    "093B097331": "2f16280342146ac54331f9f5c12f7eaa0af611b7fbf0b706187a144aad1055bb",
    "093B097333": "70e711874f00c6d8c20d89805457fb18c6f3085f3a3e5a570b51c64d9617ecb4",
    "093B096424": "379128c8189f6be69c192571386c8f4a52860e89fefd0f5943935c159f03a43e",
}
VALIDATION = {
    **ADDITIONAL,
    **{k: v for k, v in OUTPUTS.items() if k.startswith("093B")},
}
ALL_SOURCES = {**SOURCES, **ADDITIONAL}


def region(stage):
    records = {p.parent.name for p in stage.glob("*/source.json")}
    for group in (SOURCES, VALIDATION):
        if records == set(group):
            return group
    raise ValueError("Missing or mixed mapsheet groups")


# Integer millimetres in EPSG:3153, integer centimetres in CGVD2013.
POINT = np.dtype(
    [("x", "<i4"), ("y", "<i4"), ("z", "<i4"), ("cls", "u1"), ("first", "u1")]
)
PANEL = 200
CORE = 1000
BUFFER = 20


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def sheets(index, validation=False):
    selected = VALIDATION if validation else SOURCES
    wanted = {}
    with shapefile.Reader(str(index)) as reader:
        for rec in reader.iterRecords():
            key = rec.map_tile
            if key not in selected or rec.startdate != (
                "20240713" if key.startswith("093G") else "20240508"
            ):
                continue
            if key in wanted:
                raise ValueError(f"Ambiguous sheet {key}")
            wanted[key] = dict(
                file=rec.file,
                geometry=reader.shape(rec.oid).__geo_interface__,
                status=rec.status,
                reference=rec.objstore,
            )
    if set(wanted) != set(selected):
        raise ValueError("Incomplete provincial index")
    core = SOUTH if validation else "093G086444"
    extent = box(*shape(wanted[core]["geometry"]).buffer(3 * BUFFER).bounds)
    for key in (set(selected) - {core} if validation else CONTEXT):
        entry = wanted[key]
        entry["clip"] = extent.bounds
        entry["geometry"] = mapping(shape(entry["geometry"]).intersection(extent))
    return wanted


def stage(task):
    key, source, target, info, precision = task
    start = perf_counter()
    target.mkdir(parents=True, exist_ok=False)
    if sha(source) != ALL_SOURCES[key]:
        raise ValueError(f"Unrecognized input for {key}")
    project = Transformer.from_crs(3157, 3153, always_xy=True)
    if "clip" in info:
        bounds = Transformer.from_crs(3153, 3157, always_xy=True).transform_bounds(
            *info["clip"]
        )
    total = kept = 0
    with laspy.open(source, decompression_selection=ANALYSIS_FIELDS) as reader:
        if [crs.to_epsg() for crs in reader.header.parse_crs().sub_crs_list] != [
            3157,
            6647,
        ]:
            raise ValueError("Expected UTM 10N and CGVD2013")
        for p in reader.chunk_iterator(1_000_000):
            total += len(p)
            cls = np.asarray(p.classification)
            ok = (cls >= 1) & (cls <= 5) & ~np.asarray(p.withheld, dtype=bool)
            if "clip" in info:
                x, y = np.asarray(p.x), np.asarray(p.y)
                l, b, r, t = bounds
                ok &= (x >= l - 1) & (x <= r + 1) & (y >= b - 1) & (y <= t + 1)
                if not ok.any():
                    continue
            pts = np.empty(int(ok.sum()), dtype=POINT)
            x, y = project.transform(
                np.asarray(p.x)[ok], np.asarray(p.y)[ok], errcheck=True
            )
            # Reproject at the source centimetre precision before assigning cells.
            # The optional 1 mm run measures boundary sensitivity.
            pts["x"] = np.rint(x * (1000 // precision)) * precision
            pts["y"] = np.rint(y * (1000 // precision)) * precision
            pts["z"] = np.rint(np.asarray(p.z)[ok] * 100)
            pts["cls"] = cls[ok]
            pts["first"] = np.asarray(p.return_number)[ok] == 1
            if "clip" in info:
                l, b, r, t = info["clip"]
                pts = pts[(x >= l) & (x < r) & (y >= b) & (y < t)]
            kept += len(pts)
            keys = (pts["x"] // (PANEL * 1000)) * 10000 + pts["y"] // (PANEL * 1000)
            order = keys.argsort(kind="stable")
            sorted_keys = keys[order]
            starts = np.r_[0, np.flatnonzero(np.diff(sorted_keys)) + 1, len(order)]
            for a, b in zip(starts, starts[1:]):
                if a == b:
                    continue
                i, j = divmod(int(sorted_keys[a]), 10000)
                with (target / f"{i}_{j}.bin").open("ab") as f:
                    pts[order[a:b]].tofile(f)
        if (
            total != reader.header.point_count
            or sum(f.stat().st_size for f in target.glob("*.bin"))
            != kept * POINT.itemsize
        ):
            raise ValueError("Incomplete point staging")
    report = dict(
        sheet=key,
        xy_step_mm=precision,
        sha256=ALL_SOURCES[key],
        returns=total,
        retained=kept,
        seconds=round(perf_counter() - start, 3),
    )
    (target / "source.json").write_text(json.dumps(dict(**report, **info), indent=2))
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        required=True,
        help="Directory with original provincial filenames",
    )
    parser.add_argument("--index", type=Path, required=True)
    parser.add_argument(
        "--work", type=Path, required=True, help="New working directory"
    )
    parser.add_argument("--workers", type=int, choices=(1, 2, 4), default=2)
    parser.add_argument(
        "--validation",
        action="store_true",
        help="Stage only the southern check and its ring of eight neighbours",
    )
    parser.add_argument("--xy-step-mm", type=int, choices=(1, 10), default=10)
    args = parser.parse_args()
    os.environ["RAYON_NUM_THREADS"] = str(4 // args.workers)
    start = perf_counter()
    info = sheets(args.index, args.validation)
    keys = VALIDATION if args.validation else SOURCES
    tasks = [
        (k, args.source / info[k]["file"], args.work / k, info[k], args.xy_step_mm)
        for k in keys
    ]
    with ProcessPoolExecutor(args.workers, mp_context=get_context("spawn")) as pool:
        list(pool.map(stage, tasks))
    print(
        json.dumps(dict(workers=args.workers, seconds=round(perf_counter() - start, 3)))
    )
