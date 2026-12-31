"""Compare child crown proposals to marked interiors and, separately, provincial locations."""

import argparse
from pathlib import Path
import json
import numpy as np
import rasterio
from check_crown_grids import match
from faib_sources import OUTPUTS, SOUTH, sha
from validate_faib import points, REFS
from refine_crowns import BASE, PRESETS, check_grid
from refinement_blocks import sample_windows, block_points
from review_isolation import (
    UTM,
    ALBERS,
    BACK,
    INVENTORY,
    INTERIORS,
    get_points,
    saved_methods,
    interior_labels,
    isolation,
    pool,
)

DOCS = Path(__file__).resolve().parents[2] / "docs/research"
ADDED = ["pg-" + k for k in PRESETS]
METHODS = [BASE, *ADDED, "pg-raw", "pg-mean", "pg-wide"]
MAIN = "093G086444"


def products(sheet, output):
    loaded = {}
    for name in METHODS:
        root = output / sheet.name if name in ADDED else sheet
        table = np.loadtxt(root / (name + ".csv"), delimiter=",", skiprows=1, ndmin=2)
        with rasterio.open(root / (name + ".tif")) as ds:
            if ds.crs.to_epsg() != 3153 or ds.res != (1, 1):
                raise ValueError("Unexpected label grid")
            tr = ds.transform
            grid = ds.read(1)
        check_grid(grid, table, tr)
        if name in ADDED:
            old, rows, source_tr = loaded[BASE]
            if tr != source_tr or not np.array_equal(
                rows[:, :4], table[: len(rows), :4]
            ):
                raise ValueError("Source apex changed")
            parents = np.arange(int(table[:, 0].max()) + 1)
            parents[table[:, 0].astype(int)] = table[:, 6]
            if not np.array_equal(
                old, np.where(grid > 0, parents[np.maximum(grid, 0)], grid)
            ):
                raise ValueError("Split changed existing crown support")
        loaded[name] = (grid, table, tr)
    return loaded


def track(points, origin, models, native=False):
    x, y, h = points.T
    x0, y0 = origin
    px, py = x + x0, y + y0
    if native:
        px, py = ALBERS.transform(px, py)
    result = {}
    for name, (grid, tab, tr) in models.items():
        tx, ty = tab[:, 1:3].T
        if native:
            tx, ty = BACK.transform(tx, ty)
        choose = (
            (tab[:, 5] == 1)
            & (tab[:, 3] >= 5)
            & (tx >= x0)
            & (tx < x0 + 50)
            & (ty >= y0)
            & (ty < y0 + 50)
        )
        row, col = rasterio.transform.rowcol(tr, px, py)
        if (
            np.any(row < 0)
            or np.any(row >= grid.shape[0])
            or np.any(col < 0)
            or np.any(col >= grid.shape[1])
        ):
            raise ValueError("Block lies outside grid")
        ids = grid[row, col]
        result[name] = (
            int(choose.sum()),
            np.where((h >= 2) & np.isin(ids, tab[choose, 0]), ids, -1),
        )
    return result


def summarize(rows):
    return {
        name: dict(
            candidates=sum(row[name]["count"] for row in rows),
            **pool([row[name]["score"] for row in rows])
        )
        for name in rows[0]
    }


def score_block(points, marks, pred):
    ref = interior_labels(*points.T, marks)
    scores = {
        name: dict(count=n, score=isolation(ref, ids))
        for name, (n, ids) in pred.items()
    }
    return scores, ref


def check(archive, output, cache, south_cache, references, dest, plots=None):
    marks = json.loads((DOCS / "lidar-crown-interiors.json").read_text())
    fresh = json.loads((DOCS / "lidar-holdout-interiors.json").read_text())
    source = json.loads((INVENTORY / "inventory.generated.json").read_bytes())
    sets = {"original": [], "development": [], "holdout": []}
    blocks = {}
    sheets = {}
    for key in [*OUTPUTS, SOUTH]:
        (sheet,) = [path / key for path in archive if (path / key).is_dir()]
        layers = products(sheet, output)
        official = None
        if key in REFS:
            (path,) = references.glob("bc_" + key + "_*_FAIB.zip")
            if sha(path) != REFS[key]:
                raise ValueError("Unexpected provincial reference")
            official = np.array(
                [xy for xy, height in points(path).items() if height >= 5]
            )
        sheets[key] = {}
        for name, (_, tab, _) in layers.items():
            owned = tab[tab[:, 5] == 1]
            xy = owned[owned[:, 3] >= 5, 1:3]
            sheets[key][name] = dict(
                owned=len(owned),
                at_least_5m=len(xy),
                provincial=None if official is None else match(official, xy),
            )
        if key == MAIN:
            for f in source["support"]["features"]:
                k = f["properties"]["id"]
                if k not in marks and k != "7-25":
                    continue
                p = get_points(k, source)
                x0, y0 = np.rint(UTM.transform(*f["geometry"]["coordinates"][0][0]))
                x, y = UTM.transform(*p[:, :2].T)
                xyz = np.c_[x - x0, y - y0, p[:, 3]]
                pred = track(xyz, (x0, y0), layers, True)
                for name, coords, ids in saved_methods(source, k, p):
                    pred[name] = (len(coords), ids)
                named = marks.get(k, INTERIORS)
                scores, ref = score_block(xyz, named, pred)
                sets["original" if k == "7-25" else "development"].append(scores)
                blocks[k] = dict(
                    sheet=key,
                    epsg=3157,
                    origin=[x0, y0],
                    marks=len(named),
                    scores=scores,
                )
                if plots:
                    save_plots(plots, k, xyz, ref, pred)
        else:
            panel = south_cache if key == SOUTH else cache
            for j, origin in enumerate(sample_windows(sheet)):
                k = key + "-" + str(j)
                xyz = block_points(panel, *origin, sheet=key)
                pred = track(xyz, origin, layers)
                scores, ref = score_block(xyz, fresh[k], pred)
                sets["holdout"].append(scores)
                blocks[k] = dict(
                    sheet=key,
                    epsg=3153,
                    origin=origin,
                    marks=len(fresh[k]),
                    scores=scores,
                )
                if plots:
                    save_plots(plots, k, xyz, ref, pred)
        print("Checked", key, flush=True)
    totals = {}
    for name in METHODS:
        q = [sheets[k][name] for k in REFS]
        n = sum(r["provincial"]["matches_2m"] for r in q)
        ref = sum(r["provincial"]["ref"] for r in q)
        count = sum(r["at_least_5m"] for r in q)
        totals[name] = dict(
            owned=sum(r[name]["owned"] for r in sheets.values()),
            reference=ref,
            at_least_5m=count,
            matches=n,
            f1=round(2 * n / (count + ref), 5),
        )
    summary = {k: summarize(v) for k, v in sets.items()}
    dest.write_text(
        json.dumps(
            dict(summary=summary, totals=totals, sheets=sheets, blocks=blocks), indent=2
        )
        + "\n"
    )
    print(json.dumps(summary["holdout"]))


def save_plots(folder, k, xyz, ref, pred):
    folder.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        folder / (k + ".npz"),
        xyz=xyz,
        ref=ref,
        **{name: ids for name, (_, ids) in pred.items()}
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", nargs="+", required=True, type=Path)
    for k in ("output", "cache", "south-cache", "references", "dest", "plots"):
        p.add_argument("--" + k, type=Path, required=k != "plots")
    check(**vars(p.parse_args()))
