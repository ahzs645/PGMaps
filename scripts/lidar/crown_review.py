"""Apex-level watershed evidence for optional crown consolidation.

Rows increase south. Points are pixel indices of distinct treetops on the
height-above-ground raster. No inventory coordinates enter these functions.
"""

import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from pyproj import Transformer
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.segmentation import watershed


def basins(height, points, step, sigma=0.30):
    """Estimate prominence via the highest saddle leading to a higher peak.

    Returns a per-apex table and a marker-watershed raster. Integer label k
    represents input k-1. A peak with no higher neighbour above 2 m is a root.
    Heights for the union pass use the local smoothed surface, capped at
    the observed apex height. This protects an isolated short tree.
    """
    height = np.asarray(height, dtype=np.float32)
    rc = np.asarray(points)
    if height.ndim != 2 or not np.isfinite(height).all():
        raise ValueError("Expected a finite canopy raster")
    if not np.isfinite(step) or step <= 0 or not np.isfinite(sigma) or sigma < 0:
        raise ValueError("Invalid cell size or blur")
    if rc.ndim != 2 or rc.shape[1] != 2 or rc.dtype.kind not in "iu":
        raise ValueError("Expected integer row and column indices")
    n = len(rc)
    if n and (
        (rc < 0).any() or (rc >= height.shape).any() or len(np.unique(rc, axis=0)) != n
    ):
        raise ValueError("Markers must be distinct and inside the raster")
    idx = tuple(rc.T)
    if (height[idx] < 2).any():
        raise ValueError("Markers must be at least 2 m high")
    marks = np.zeros(height.shape, dtype=np.int32)
    marks[idx] = np.arange(1, n + 1)
    if not n:
        return {
            k: np.empty(0, dtype=int if k == "parent" else float)
            for k in ("area", "drop", "parent", "top", "mass")
        }, marks
    # Bridge sub-metre sampling gaps. Keep unsampled ground out of the canopy mask.
    radius = max(0, round(0.25 / step))
    surface = ndi.maximum_filter(np.maximum(height, 0), size=2 * radius + 1)
    surface = ndi.gaussian_filter(surface, sigma / step)
    mask = surface >= 2
    mask[idx] = True
    ids = watershed(-surface, marks, mask=mask)
    peak = height[idx]
    top = np.minimum(peak, ndi.maximum_filter(surface, 2 * radius + 1)[idx])
    area = np.bincount(ids.ravel(), minlength=n + 1)[1:] * step**2
    mass = (
        np.bincount(ids.ravel(), weights=(height >= 2).ravel(), minlength=n + 1)[1:]
        * step**2
    )
    # All contacts across cell faces, in decreasing order of pass height.
    a, b, v = [], [], []
    for x, y in ((np.s_[:-1, :], np.s_[1:, :]), (np.s_[:, :-1], np.s_[:, 1:])):
        i, j = ids[x], ids[y]
        good = (i != j) & (i > 0) & (j > 0)
        a.append(i[good] - 1)
        b.append(j[good] - 1)
        v.append(np.minimum(surface[x][good], surface[y][good]))
    a, b, v = map(np.concatenate, (a, b, v))
    parent = np.arange(n)
    root = np.arange(n)
    drop = top.copy()

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    for k in np.argsort(-v, kind="stable"):
        i, j = find(a[k]), find(b[k])
        if i == j:
            continue
        if (top[i], peak[i], -i) > (top[j], peak[j], -j):
            i, j = j, i
        root[i] = parent[i] = j
        drop[i] = max(0.0, top[i] - v[k])
    return {"area": area, "drop": drop, "parent": parent, "top": top, "mass": mass}, ids


def crown_groups(xyh, prominence, *, reach=0.08, cap=3.0, valley=0.03):
    """Return one representative per proposed group. Treat these as review flags.

    Process higher peaks first. Distance must be within reach times the
    shorter height and the weaker summit must have shallow prominence.
    Every member is compared directly with its surviving representative.
    """
    a = np.asarray(xyh, dtype=float)
    prom = np.asarray(prominence, dtype=float)
    if (
        a.ndim != 2
        or a.shape[1] != 3
        or not np.isfinite(a).all()
        or (a[:, 2] <= 0).any()
    ):
        raise ValueError("Use finite projected XY and positive heights above ground")
    if prom.shape != (len(a),) or not np.isfinite(prom).all() or (prom < 0).any():
        raise ValueError("Expected one non-negative prominence per peak")
    if not (0 < reach <= 1 and 0 < cap <= 10 and 0 <= valley <= 1):
        raise ValueError("Invalid crown thresholds")
    owners = np.arange(len(a))
    pairs = cKDTree(a[:, :2]).query_pairs(cap, output_type="ndarray")
    i, j = pairs.T
    swap = a[i, 2] < a[j, 2]
    i, j = np.where(swap, j, i), np.where(swap, i, j)
    close = np.linalg.norm(a[i, :2] - a[j, :2], axis=1) <= reach * a[j, 2]
    take = close & (prom[j] <= valley * a[j, 2])
    i, j = i[take], j[take]
    for k in np.lexsort((j, i, -a[i, 2])):
        if owners[i[k]] == i[k] and owners[j[k]] == j[k]:
            owners[j[k]] = i[k]
    return owners


def fine_markers(h):
    """Return the 25 cm cell of the highest return near each smoothed peak."""
    smooth = ndi.gaussian_filter(ndi.maximum_filter(h, 3), 1.2)
    r, c = np.nonzero((smooth >= 5) & (smooth == ndi.maximum_filter(smooth, 7)))
    dy, dx = np.mgrid[-2:3, -2:3].reshape(2, -1)
    rows = np.clip(r[:, None] + dy, 0, h.shape[0] - 1)
    cols = np.clip(c[:, None] + dx, 0, h.shape[1] - 1)
    best = h[rows, cols].argmax(1)
    ii = np.arange(len(best))
    rc = np.unique(np.c_[rows[ii, best], cols[ii, best]], axis=0)
    return rc[h[tuple(rc.T)] >= 2]


def tiles(raster, core=1800, halo=32):
    """Assign seam peaks once and resolve conflicts across tiles downstream."""
    for i in range(0, raster.shape[0], core):
        for j in range(0, raster.shape[1], core):
            r, c = max(0, i - halo), max(0, j - halo)
            a = np.asarray(
                raster[r : i + core + halo, c : j + core + halo], dtype=np.float32
            )
            rc = fine_markers(a)
            if not len(rc):
                continue
            t, _ = basins(a, rc, 0.25)
            for (y, x), v in zip(rc, t["drop"]):
                if i <= r + y < i + core and j <= c + x < j + core:
                    yield int(r + y), int(c + x), float(a[y, x]), float(v)


def write_review(raster, xmin, ymax, epsg, digest, path):
    """Write all original peaks and proposed groups, with no survey-specific shift."""
    data = np.asarray(list(tiles(raster)), float).reshape(-1, 4)
    r, c, h, v = data.T
    xyh = np.column_stack((xmin + (c + 0.5) * 0.25, ymax - (r + 0.5) * 0.25, h))
    owner = crown_groups(xyh, v)
    tr = Transformer.from_crs(epsg, 4326, always_xy=True)
    labels = [f"fine-{int(y)}-{int(x)}" for y, x in data[:, :2]]
    points = []
    for i, (x, y, z) in enumerate(xyh):
        k = owner[i]
        prop = {
            "id": labels[i],
            "method": "fine-review",
            "height_m": round(z, 3),
            "prominence_m": round(v[i], 3),
            "representative": labels[k],
            "review": bool(k != i),
            "distance_m": round(float(np.linalg.norm(xyh[k, :2] - [x, y])), 3),
        }
        points.append(
            {
                "type": "Feature",
                "properties": prop,
                "geometry": {
                    "type": "Point",
                    "coordinates": tr.transform(x, y, errcheck=True),
                },
            }
        )
    result = {
        "type": "FeatureCollection",
        "source_sha256": digest,
        "source_epsg": epsg,
        "method": "25 cm treetops, 8% reach up to 3 m and 3% prominence. Proposed groups only.",
        "candidate_count": len(points),
        "review_count": int((owner != np.arange(len(owner))).sum()),
        "features": points,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as tmp:
        dest = Path(tmp) / "review.geojson"
        dest.write_text(
            json.dumps(result, allow_nan=False, separators=(",", ":")) + "\n"
        )
        dest.replace(path)
    return result


def from_las(source, epsg, digest, path, *, ground=None, valid=None, origin=None):
    """Read normalized LAS or interpolate heights from the BC processor's 1 m DTM."""
    import laspy

    crs = Transformer.from_crs(epsg, 4326, always_xy=True).source_crs
    if not crs.is_projected or any(
        ax.unit_conversion_factor != 1 for ax in crs.axis_info[:2]
    ):
        raise ValueError("A projected metre CRS is required")
    if ground is not None and (
        origin is None or valid is None or valid.shape != ground.shape
    ):
        raise ValueError("Specify terrain origin and validity grid")
    with laspy.open(source) as reader, TemporaryDirectory() as tmp:
        header = reader.header
        xmin, ymax = np.floor(header.mins[0]), np.ceil(header.maxs[1])
        width = int((header.maxs[0] - xmin) * 4) + 1
        height = int((ymax - header.mins[1]) * 4) + 1
        if width * height > 400_000_000:
            raise ValueError("Use smaller survey tiles for crown review")
        raster = np.memmap(
            Path(tmp) / "fine.f32", mode="w+", dtype="f", shape=(height, width)
        )
        raster[:] = -1
        for q in reader.chunk_iterator(1_000_000):
            x, y, z = np.asarray(q.x), np.asarray(q.y), np.asarray(q.z)
            ok = ~np.isin(q.classification, [7, 12, 18]) & ~np.asarray(
                q.withheld, dtype=bool
            )
            if ground is not None:
                u, v = x - origin[0], origin[1] - y
                iy, ix = np.floor(v).astype(int), np.floor(u).astype(int)
                ok &= (
                    (iy >= 0)
                    & (ix >= 0)
                    & (iy < valid.shape[0])
                    & (ix < valid.shape[1])
                )
                ok[ok] = valid[iy[ok], ix[ok]]
                z = z - ndi.map_coordinates(
                    ground, [v - 0.5, u - 0.5], order=1, mode="nearest"
                )
            ok &= np.isfinite(z) & (z >= -1)
            iy = np.floor((ymax - y[ok]) * 4).astype(int)
            ix = np.floor((x[ok] - xmin) * 4).astype(int)
            np.maximum.at(raster, (iy, ix), np.maximum(z[ok], 0))
        write_review(raster, xmin, ymax, epsg, digest, path)
        del raster


def add_review_option(parser):
    parser.add_argument(
        "--crown-review-out",
        type=Path,
        help="Optional separate GeoJSON with fine peaks and possible branch duplicates",
    )


def validate_review(parser, args):
    if not args.crown_review_out:
        return
    dest = args.crown_review_out.resolve()
    for k in ("output", "work", "source", "registration_out", "tree_controls"):
        f = getattr(args, k, None)
        if f and dest.is_relative_to(f.resolve()):
            parser.error(
                "Keep the crown review separate from source, analysis, published files and registration"
            )
    if dest.exists():
        parser.error("Choose a new path for the crown review")
