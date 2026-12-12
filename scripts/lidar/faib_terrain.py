"""Ground TIN and point-normalized canopy surfaces on the provincial lattice.

Each 1 km core is evaluated in 200 m panels to bound working memory. Every
panel reads ground neighbours before writing only its own half-open cells.
"""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from time import perf_counter

import numpy as np
from scipy.interpolate import LinearNDInterpolator

from faib_sources import BUFFER, CORE, PANEL, POINT, ALL_SOURCES, region


def ground_tin(ground):
    """Average coincident XY and retain relative coordinates for Qhull."""
    xy, inverse, counts = np.unique(
        ground[:, :2], axis=0, return_inverse=True, return_counts=True
    )
    if len(xy) < 3 or np.linalg.matrix_rank(xy - xy[0]) < 2:
        return None
    return LinearNDInterpolator(xy, np.bincount(inverse, weights=ground[:, 2]) / counts)


def terrain(panel, stage, buffer, ground_mask=None, capture=None):
    i, j = panel
    x0, y0 = i * PANEL * 1000, j * PANEL * 1000
    low, high = -1000 * buffer, 1000 * (PANEL + buffer)
    grounds = []
    core = []
    for tx in range(i - 1, i + 2):
        for ty in range(j - 1, j + 2):
            for key in ALL_SOURCES:
                path = stage / key / f"{tx}_{ty}.bin"
                if not path.exists():
                    continue
                pts = np.memmap(path, mode="r", dtype=POINT)
                if (tx, ty) == panel:
                    core.append(pts[pts["cls"] != 2])
                p = pts[pts["cls"] == 2]
                x, y = p["x"] - x0, p["y"] - y0
                if (tx, ty) == panel and ground_mask is not None:
                    ground_mask[PANEL - 1 - y // 1000, x // 1000] = True
                use = (x >= low) & (x < high) & (y >= low) & (y < high)
                if use.any():
                    grounds.append(
                        np.column_stack(
                            [x[use] / 1000, y[use] / 1000, p["z"][use] / 100]
                        )
                    )
    tin = ground_tin(np.concatenate(grounds)) if grounds else None
    shape = (PANEL, PANEL)
    bem = np.full(shape, np.nan, dtype="f4")
    chm = bem.copy()
    data = np.concatenate(core)
    x, y = data["x"] - x0, data["y"] - y0
    cell = (PANEL - 1 - y // 1000) * PANEL + x // 1000
    if ground_mask is not None:
        ground_mask.ravel()[cell] = False
    if tin is None:
        return (
            bem,
            chm,
            np.empty(0, "f4"),
            np.empty(0, "u2"),
            np.empty(0, bool),
            len(data),
        )
    rows, cols = np.indices(shape)
    bem[:] = tin(cols + 0.5, PANEL - rows - 0.5)
    # Spatial ordering drastically reduces the search for adjacent simplices.
    order = cell.argsort(kind="stable")
    cell = cell[order]
    ground = tin(x[order] / 1000, y[order] / 1000)
    height = np.maximum(data["z"][order] / 100 - ground, 0)
    # The first pass retains extremes for review before applying any CHM ceiling.
    good = np.isfinite(height)
    np.fmax.at(chm.ravel(), cell[good], height[good].astype("f4"))
    groups = (cell // PANEL // 20) * (PANEL // 20) + (cell % PANEL) // 20
    if capture is not None:
        # Keep the original point-to-height correspondence before metric filters.
        capture(x[order], y[order], height)
    # CSM only, section 5.3.1. Keep zero-height observations in denominators.
    keep = good & (height <= 90)
    return (
        bem,
        chm,
        height[keep].astype("f4"),
        groups[keep].astype("u2"),
        data["first"][order][keep].astype(bool),
        int((~good).sum()),
    )


def process(task):
    panel, stage, out, buffer = task
    x, y = panel
    per_core = CORE // PANEL
    folder = out / f"{x//per_core}_{y//per_core}"
    folder.mkdir(exist_ok=True)
    dest = folder / f"{x}_{y}.npz"
    if dest.exists():
        raise FileExistsError(dest)
    start = perf_counter()
    ground_mask = np.zeros((PANEL, PANEL), dtype=bool)
    bem, chm, h, g, first, missing = terrain(panel, stage, buffer, ground_mask)
    tmp = dest.with_suffix(".tmp.npz")
    np.savez(
        tmp, bem=bem, chm=chm, height=h, group=g, first=first, ground_only=ground_mask
    )
    tmp.replace(dest)
    return dict(
        panel=panel,
        seconds=round(perf_counter() - start, 3),
        missing_ground=missing,
        returns=len(h),
    )


def panels(stage):
    keys = set()
    precision = set()
    for key, sha in region(stage).items():
        directory = stage / key
        source = json.loads((directory / "source.json").read_text())
        precision.add(source["xy_step_mm"])
        paths = list(directory.glob("*.bin"))
        if (
            source["sha256"] != sha
            or sum(p.stat().st_size for p in paths)
            != source["retained"] * POINT.itemsize
        ):
            raise ValueError(f"Incomplete source {key}")
        keys.update(tuple(map(int, p.stem.split("_"))) for p in paths)
    if len(precision) != 1:
        raise ValueError("Mixed source precisions")
    return sorted(keys)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--workers", default=4, type=int, choices=range(1, 5))
    args = parser.parse_args()
    start = perf_counter()
    tasks = [(panel, args.stage, args.output, BUFFER) for panel in panels(args.stage)]
    args.output.mkdir(parents=True, exist_ok=False)
    with ProcessPoolExecutor(args.workers) as pool:
        results = []
        for result in pool.map(process, tasks):
            results.append(result)
            if len(results) % 10 == 0:
                print(
                    len(results),
                    len(tasks),
                    round(perf_counter() - start, 2),
                    flush=True,
                )
    summary = dict(
        workers=args.workers,
        panels=len(results),
        seconds=round(perf_counter() - start, 2),
        missing_ground=sum(row["missing_ground"] for row in results),
        csm_returns=sum(row["returns"] for row in results),
    )
    print(json.dumps(summary))
    (args.output / "completed.json").write_text(
        json.dumps(dict(summary, details=results), indent=2)
    )
