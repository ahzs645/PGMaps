"""Summarise a frozen map, retaining separate old-forest and patch reporting units."""

import json
import sys
from pathlib import Path

import cv2
import numpy as np
import rasterio.features
import shapely as shp
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from grid import TRANSFORM, W, H, RES

ROOT = Path(__file__).resolve().parents[2] / "packages/legal-rules"
ORDER = json.loads(
    (ROOT / "rules/bc/prince-george/2004-biodiversity-order.json").read_text()
)
BOARD = json.loads((ROOT / "observations/fpb-irc-235.json").read_text())
AGE = {
    (r["district"], r["unit"]): r["minimumAge"] for r in BOARD["oldForest2019"]["units"]
}
cv2.setNumThreads(1)


def disk(metres):
    r = metres // RES
    return (
        np.arange(-r, r + 1)[:, None] ** 2 + np.arange(-r, r + 1) ** 2 <= r * r
    ).astype("uint8")


def interior(vri, bit):
    # Work across boundaries. Retain a whole connected remnant if it has a 100 m core.
    edge = cv2.dilate(vri & 32, disk(200))
    remnants = ((vri & (bit + 2)) == bit + 2) & (edge == 0)
    del edge
    mask = remnants.view("uint8")
    count, labels = cv2.connectedComponents(mask, connectivity=4)
    keep = np.zeros(count, dtype=bool)
    keep[labels[cv2.erode(mask, disk(100)) > 0]] = True
    keep[0] = False
    return keep[labels]


def merge(patches, stage):
    # Mirror forest-patches/analysis.ts. Stage eligibility uses the current envelope area.
    active, result = [], []
    for patch in patches:
        ha = round(patch[0].area / 10000, 8)
        limit = stage.get("upperInitialPatchHa")
        eligible = ha < limit if limit is not None else ha > stage["lowerPatchHa"]
        (active if eligible else result).append(patch)
    if not active:
        return result
    shapes = [p[0] for p in active]
    i, j = shp.STRtree(shapes).query(
        shapes, predicate="dwithin", distance=stage["joinDistanceMetres"] + 1e-6
    )
    graph = coo_matrix((np.ones(len(i), dtype=bool), (i, j)), shape=(len(active),) * 2)
    n, ids = connected_components(graph, directed=False)
    groups = [[] for _ in range(n)]
    for i, group in enumerate(ids):
        groups[group].append(active[i])
    radius = stage["bufferMetres"]
    for group in groups:
        if len(group) == 1:
            result.append(group[0])
        else:
            expanded = shp.union_all(
                shp.buffer([p[0] for p in group], radius, quad_segs=8)
            )
            merged = shp.buffer(expanded, -radius, quad_segs=8)
            assert merged.area > 0
            result.append((merged, [k for _, parts in group for k in parts]))
    return result


def young_bins(vri, zones, n, class_file=None):
    young = (vri & 64) != 0
    count, labels = cv2.connectedComponents(young.view("uint8"), connectivity=4)
    parts = labels[young]
    where = zones[young].astype("int32")
    outlines = rasterio.features.shapes(
        labels, mask=young, transform=TRANSFORM, connectivity=4
    )
    patches = [(shp.geometry.shape(g).buffer(0), [int(i)]) for g, i in outlines]
    assert len(patches) == count - 1
    del labels, young, outlines
    print("Young components", len(patches), flush=True)
    for stage in ORDER["implementationPolicy"]["patchMergeStages"]:
        patches = merge(patches, stage)
        print(stage["joinDistanceMetres"], "m", len(patches), flush=True)
    bins = np.full(count, 4, dtype="uint8")
    for geom, members in patches:
        # Flag clipped patches and the two gaps in the printed size limits.
        left, bottom, right, top = geom.bounds
        if (
            left <= TRANSFORM.c
            or bottom <= TRANSFORM.f - H * RES
            or right >= TRANSFORM.c + W * RES
            or top >= TRANSFORM.f
        ):
            continue
        ha = round(geom.area / 10000, 8)
        bins[members] = (
            0
            if ha < 50
            else (
                1
                if 51 <= ha <= 100
                else 2 if 101 <= ha <= 1000 else 3 if ha > 1000 else 4
            )
        )
    # Keep the class of each original young cell, in row-major order. A later
    # dated land mask changes reportable hectares, never the whole-patch class.
    classes = bins[parts]
    if class_file is not None:
        np.save(class_file, classes)
    return np.bincount(where * 5 + classes, minlength=n * 5).reshape(n, 5)


def main(year):
    keys = json.loads(Path("zones.json").read_text())
    zones = np.load("zones.npy", mmap_mode="r")
    vri = np.load(f"vri{year}.npy", mmap_mode="r")
    n = len(keys) + 1
    assert zones.shape == vri.shape == (H, W)
    assert vri.dtype == np.uint8
    # Joint histogram avoids treating a missing pixel as an observation.
    hist = np.zeros((n, 128), dtype="int64")
    for i in range(0, H, 500):
        codes = zones[i : i + 500].astype("uint16") * 128 + vri[i : i + 500]
        hist += np.bincount(codes.ravel(), minlength=n * 128).reshape(n, 128)
    flags = np.arange(128)
    old = {}
    for threshold, bit in [(121, 8), (141, 16)]:
        print("Interior", threshold, flush=True)
        inside = np.bincount(zones[interior(vri, bit)], minlength=n)
        for d, u in AGE:
            if AGE[d, u] != threshold:
                continue
            codes = [i for i, k in enumerate(keys, 1) if k[:2] == [d, u]]
            assert codes
            h = hist[codes].sum(axis=0)
            base = h[flags & 2 > 0].sum()
            aged = h[flags & 6 == 6].sum()
            area = h[flags & (bit + 2) == bit + 2].sum()
            interior_area = inside[codes].sum()
            assert 0 <= interior_area <= area <= aged <= base <= h.sum() - h[0]
            old[d, u] = dict(
                age=threshold,
                base=base / 16,
                unknown=(base - aged) / 16,
                old=area / 16,
                interior=interior_area / 16,
                missing=h[0] / 16,
                total=h.sum() / 16,
            )
    young = young_bins(vri, zones, n, f"classes{year}.npy")
    assert np.array_equal(young.sum(axis=1), hist[:, flags & 64 > 0].sum(axis=1))
    rows = []
    for district, unit, ndu in keys:
        codes = [i for i, (d, _, k) in enumerate(keys, 1) if d == district and k == ndu]
        h = hist[codes].sum(axis=0)
        rows.append(
            dict(
                stock=old.get((district, unit)),
                patches=(young[codes].sum(axis=0) / 16).tolist(),
                missing=h[0] / 16,
                total=h.sum() / 16,
            )
        )
    Path(f"stats{year}.json").write_text(json.dumps(rows))


if __name__ == "__main__":
    main(int(sys.argv[1]))
