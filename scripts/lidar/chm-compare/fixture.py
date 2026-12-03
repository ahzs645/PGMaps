"""Tiny point clouds whose canopy rasters are known exactly, and the check of each library against them.

    python fixture.py make  <dir>            # writes fixture_p2r.las, fixture_tin.las, expected.npz
    python fixture.py check <dir> <outputs>  # compares <outputs>/<prefix>_<product>.tif with expected

The point clouds are already heights above ground (the canopy step's input), on a 10 m square at
500000, 5000000 in UTM zone 10 (EPSG:26910). Coordinates sit on the LAS scale (1 mm) so a point on a
cell edge is exactly on it.

fixture_p2r.las, the highest-return rasters at 1 m and 0.5 m, with:
  points inside cells at several heights, first and later returns; two returns at one XY; equal
  heights; a cell holding only a negative height (expected 0, as every library clamps); 80 m (kept)
  and 80.01 m (dropped); noise (7), high noise (18) and withheld returns above a lower ordinary one
  (all three dropped); points exactly on a vertical edge, a horizontal edge, an inner corner and the
  top edge of the square; empty cells (no data).
  A point on an edge belongs to the cell to its right (x) and, for y, either to the cell below (rows
  counted from the top) or above (rows counted from the bottom). Both are written as expectations, so
  the check says which rule each library follows.

fixture_tin.las, TIN and pit-free at 0.5 m: first returns scattered at random (seeded) over a smooth
crown surface with a few deep pits, and a pair 1 m apart in plan whose heights differ by 2 m (2.24 m
long in 3D), which a 1.5 m edge limit drops in 3D and keeps in plan. Expected rasters: the Delaunay
TIN read at cell centres (SciPy), and pit-free with the edge limit in plan (lidR's rule) and in 3D
(Whitebox's), the layers' maximum.
"""

import json
import sys
from pathlib import Path

import laspy
import numpy as np

X0, Y0, X1, Y1 = 500000.0, 5000000.0, 500010.0, 5000010.0
THRESHOLDS = [0, 2, 5, 10, 15, 20, 25, 30]


def write_las(path: Path, pts: list[dict]):
    header = laspy.LasHeader(point_format=6, version="1.4")
    header.scales = np.array([0.001, 0.001, 0.001])
    header.offsets = np.array([X0, Y0, 0.0])
    header.add_crs(__import__("pyproj").CRS.from_epsg(26910))
    las = laspy.LasData(header)
    las.x = np.array([p["x"] for p in pts])
    las.y = np.array([p["y"] for p in pts])
    las.z = np.array([p["z"] for p in pts])
    las.return_number = np.array([p.get("ret", 1) for p in pts], dtype=np.uint8)
    las.number_of_returns = np.array([max(p.get("ret", 1), p.get("n", 1)) for p in pts], dtype=np.uint8)
    las.classification = np.array([p.get("cls", 1) for p in pts], dtype=np.uint8)
    las.withheld = np.array([p.get("withheld", False) for p in pts], dtype=bool)
    las.gps_time = np.arange(len(pts), dtype=np.float64)
    las.write(path)


def p2r_points() -> list[dict]:
    pts = []
    # ordinary points in the left half, several per 1 m cell, first and later returns
    rng = np.random.default_rng(7)
    for cx in range(0, 4):
        for cy in range(0, 10):
            for k in range(3):
                pts.append({"x": X0 + cx + 0.1 + 0.8 * rng.random(), "y": Y0 + cy + 0.1 + 0.8 * rng.random(),
                            "z": round(float(rng.uniform(0, 40)), 3), "ret": 1 + k % 2, "n": 2})
    c = lambda col, row: (X0 + col + 0.5, Y0 + row + 0.5)  # 1 m cell centre, row counted from the bottom
    x, y = c(5, 1)
    pts += [{"x": x, "y": y, "z": 12.0}, {"x": x, "y": y, "z": 17.5, "ret": 2, "n": 2}]  # one XY, two returns
    x, y = c(6, 1)
    pts += [{"x": x - 0.2, "y": y, "z": 9.0}, {"x": x + 0.2, "y": y, "z": 9.0}]  # a tie
    x, y = c(7, 1)
    pts += [{"x": x, "y": y, "z": -0.5}]  # only a negative height
    x, y = c(5, 3)
    pts += [{"x": x, "y": y, "z": 80.0}]  # exactly 80 m, kept
    x, y = c(6, 3)
    pts += [{"x": x, "y": y, "z": 80.01}]  # above 80 m, dropped: the cell is empty
    for col, kind in ((5, {"cls": 7}), (6, {"cls": 18}), (7, {"withheld": True})):
        x, y = c(col, 5)
        pts += [{"x": x - 0.2, "y": y, "z": 6.0}, {"x": x + 0.2, "y": y, "z": 30.0, **kind}]
    # on edges: x = 500006.000 between columns 5 and 6; y = 5000007.000 between rows 6 and 7 (from
    # the bottom); a corner at 500008.000, 5000008.000; the square's top edge at y = 5000010.000
    pts += [{"x": X0 + 6.0, "y": Y0 + 6.5, "z": 21.0}]
    pts += [{"x": X0 + 8.5, "y": Y0 + 7.0, "z": 22.0}]
    pts += [{"x": X0 + 8.0, "y": Y0 + 8.0, "z": 23.0}]
    pts += [{"x": X0 + 5.5, "y": Y1, "z": 24.0}]
    return pts


def expected_p2r(pts: list[dict], res: float, rows_from: str) -> np.ndarray:
    n = int(round((X1 - X0) / res))
    out = np.full((n, n), np.nan)
    for p in pts:
        if p.get("cls", 1) in (7, 18) or p.get("withheld") or p["z"] > 80:
            continue
        col = int(np.floor(round((p["x"] - X0) / res, 9)))
        if rows_from == "top":
            row = int(np.floor(round((Y1 - p["y"]) / res, 9)))
        else:
            row = n - 1 - int(np.floor(round((p["y"] - Y0) / res, 9)))
        if not (0 <= col < n and 0 <= row < n):
            continue
        z = max(p["z"], 0.0)
        out[row, col] = z if np.isnan(out[row, col]) else max(out[row, col], z)
    return out


def tin_points() -> list[dict]:
    rng = np.random.default_rng(11)
    n = 900  # about 9 a square metre, like the LidarBC tiles' first returns
    x = X0 + 0.2 + 9.6 * rng.random(n)
    y = Y0 + 0.2 + 9.6 * rng.random(n)
    z = 18 + 6 * np.sin((x - X0) / 2.0) * np.cos((y - Y0) / 3.0)
    pits = rng.choice(n, 25, replace=False)
    z[pits] = rng.uniform(0.5, 4.0, pits.size)  # returns that went deep into the crown
    pts = [{"x": float(a), "y": float(b), "z": round(float(c), 3)} for a, b, c in zip(x, y, z)]
    # a short steep pair: 1 m apart in plan, 2 m apart in height
    pts += [{"x": X0 + 4.25, "y": Y0 + 4.25, "z": 20.0}, {"x": X0 + 5.25, "y": Y0 + 4.25, "z": 22.0}]
    return pts


def tin_raster(x, y, z, res=0.5, max_edge=0.0, edge3d=False) -> np.ndarray:
    from scipy.spatial import Delaunay

    n = int(round((X1 - X0) / res))
    out = np.full((n, n), np.nan)
    if len(x) < 3:
        return out
    # local coordinates: at UTM magnitudes (5,000,000 m) Qhull's triangulation and barycentric
    # transform lose enough precision to pick the wrong triangle, which put this file's answer
    # metres off while lidR, lasR and PDAL agreed with each other to the millimetre
    pts = np.column_stack([x - X0, y - Y0])
    tri = Delaunay(pts)
    cx = (np.arange(n) + 0.5) * res
    cy = (Y1 - Y0) - (np.arange(n) + 0.5) * res
    gx, gy = np.meshgrid(cx, cy)
    q = np.column_stack([gx.ravel(), gy.ravel()])
    s = tri.find_simplex(q)
    valid = s >= 0
    simp = tri.simplices[s[valid]]
    if max_edge > 0:
        a, b, c = simp[:, 0], simp[:, 1], simp[:, 2]
        def d2(i, j):
            e = (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2
            return e + ((z[i] - z[j]) ** 2 if edge3d else 0)
        keep = np.maximum.reduce([d2(a, b), d2(b, c), d2(c, a)]) <= max_edge**2
    else:
        keep = np.ones(simp.shape[0], bool)
    T = tri.transform[s[valid]]
    bary = np.einsum("ijk,ik->ij", T[:, :2, :], q[valid] - T[:, 2, :])
    w = np.column_stack([bary, 1 - bary.sum(axis=1)])
    vals = (w * z[simp]).sum(axis=1)
    flat = out.ravel()
    idx = np.flatnonzero(valid)
    flat[idx[keep]] = vals[keep]
    return np.clip(flat.reshape(n, n), 0, None)


def expected_tin(pts):
    x = np.array([p["x"] for p in pts]); y = np.array([p["y"] for p in pts]); z = np.array([p["z"] for p in pts])
    out = {"tin_050": tin_raster(x, y, z)}
    for name, edge3d in (("pitfree_050_plan", False), ("pitfree_050_3d", True)):
        layers = []
        for th in THRESHOLDS:
            m = z >= th
            layers.append(tin_raster(x[m], y[m], z[m], max_edge=0 if th == 0 else 1.5, edge3d=edge3d))
        out[name] = np.fmax.reduce(layers)
    return out


def make(d: Path):
    d.mkdir(parents=True, exist_ok=True)
    p = p2r_points()
    t = tin_points()
    write_las(d / "fixture_p2r.las", p)
    write_las(d / "fixture_tin.las", t)
    exp = {}
    for res, name in ((1.0, "p2r_1m"), (0.5, "p2r_050")):
        exp[f"{name}__top"] = expected_p2r(p, res, "top")
        exp[f"{name}__bottom"] = expected_p2r(p, res, "bottom")
    exp.update(expected_tin(t))
    np.savez(d / "expected.npz", **exp)
    (d / "bounds.json").write_text(json.dumps([X0, Y0, X1, Y1]))


def read(path: Path, shape) -> np.ndarray | None:
    import rasterio

    if not path.exists():
        return None
    with rasterio.open(path) as src:
        a = src.read(1).astype(np.float64)
        if src.nodata is not None and not np.isnan(src.nodata):
            a[a == src.nodata] = np.nan
        if a.shape != shape or abs(src.transform.c - X0) > 1e-6 or abs(src.transform.f - Y1) > 1e-6:
            return None
    return a


def compare(got: np.ndarray, want: np.ndarray, tol=1e-3) -> dict:
    gn, wn = np.isnan(got), np.isnan(want)
    both = ~gn & ~wn
    diff = np.abs(got - want)[both]
    return {
        "cells": int(want.size),
        "same_empty": int((gn & wn).sum()),
        "missing": int((gn & ~wn).sum()),
        "extra": int((~gn & wn).sum()),
        "equal": int((diff <= tol).sum()),
        "different": int((diff > tol).sum()),
        "max_abs_diff_m": round(float(diff.max()), 4) if diff.size else None,
    }


def check(d: Path, outputs: Path) -> dict:
    exp = dict(np.load(d / "expected.npz"))
    report = {}
    for prefix_dir in sorted(p for p in outputs.iterdir() if p.is_dir()):
        engine = prefix_dir.name.split("__")[0]
        fixture = prefix_dir.name.split("__")[1]
        for tif in sorted(prefix_dir.glob("*.tif")):
            product = tif.stem.split("_", 1)[1]
            if fixture == "p2r" and product in ("p2r_1m", "p2r_050"):
                for rule in ("top", "bottom"):
                    want = exp[f"{product}__{rule}"]
                    got = read(tif, want.shape)
                    report.setdefault(engine, {})[f"{product} rows from {rule}"] = compare(got, want) if got is not None else "grid differs"
            elif fixture == "tin" and (product.startswith("tin_050") or product.startswith("pitfree_050")):
                targets = ["tin_050"] if product.startswith("tin") else ["pitfree_050_plan", "pitfree_050_3d"]
                for target in targets:
                    want = exp[target]
                    got = read(tif, want.shape)
                    report.setdefault(engine, {})[f"{product} vs {target}"] = compare(got, want, tol=0.01) if got is not None else "grid differs"
    (outputs / "fixture_check.json").write_text(json.dumps(report, indent=1))
    return report


if __name__ == "__main__":
    if sys.argv[1] == "make":
        make(Path(sys.argv[2]))
    else:
        print(json.dumps(check(Path(sys.argv[2]), Path(sys.argv[3])), indent=1))
