"""Link proposed crown splits to stable inventory IDs without rewriting saved review keys."""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
import rasterio
from experimental_crowns import CrownExport
from faib_sources import sha
from refine_crowns import BASE, PRESETS, check_grid
from review_isolation import INVENTORY, UTM, BACK, ALBERS


def run(sheet, refined, native, dest):
    data = json.loads((INVENTORY / "inventory.generated.json").read_bytes())
    old = json.loads(
        gzip.decompress((INVENTORY.parent / "regional/data/crowns.grid").read_bytes())
    )
    package = CrownExport(
        data, native, sheet, INVENTORY.parent / "volume/vri.generated.json"
    )
    if (
        package.version != old["grids"]
        or sheet.name != "093G086444"
        or refined.name != sheet.name
    ):
        raise ValueError("Rebuild from the exact parent grids")
    package.version["parent_revision"] = old["revision"]
    for preset in PRESETS:
        method = "pg-" + preset
        with rasterio.open(refined / (method + ".tif")) as ds:
            grid = ds.read(1)
            tr = ds.transform
        table = np.loadtxt(refined / (method + ".csv"), delimiter=",", skiprows=1)
        check_grid(grid, table, tr)
        package.version[method] = sha(refined / (method + ".tif"))
        package.version[method + "_table"] = sha(refined / (method + ".csv"))
        x, y = BACK.transform(*table[:, 1:3].T)
        for f in data["support"]["features"]:
            key = f["properties"]["id"]
            prev = [
                t["properties"]
                for t in old["features"]
                if t["properties"]["method"] == BASE and t["properties"]["chunk"] == key
            ]
            if not prev:
                continue
            a, b = np.rint(UTM.transform(*f["geometry"]["coordinates"][0][0]))
            choose = (
                (table[:, 5] == 1)
                & (table[:, 3] >= 5)
                & (x >= a)
                & (x < a + 50)
                & (y >= b)
                & (y < b + 50)
            )
            original = {}
            for p in prev:
                col, row = (~tr) * ALBERS.transform(*UTM.transform(p["lon"], p["lat"]))
                original[int(grid[int(row), int(col)])] = p["label"]
            if len(original) != len(prev) or set(original) != set(
                table[choose & (table[:, 0] == table[:, 6]), 0]
            ):
                raise ValueError("New grid lost a parent peak")
            index = np.flatnonzero(choose)
            rows = table[index]
            # Reuse the shared polygon and terrain sampler with dense local markers.
            rr, cc = rasterio.transform.rowcol(tr, *rows[:, 1:3].T)
            sl = np.s_[
                max(0, rr.min() - 48) : rr.max() + 49,
                max(0, cc.min() - 48) : cc.max() + 49,
            ]
            lookup = np.zeros(int(grid.max()) + 1, "i4")
            lookup[rows[:, 0].astype(int)] = np.arange(len(rows)) + 1
            local = lookup[np.maximum(grid[sl], 0)]
            counts = np.bincount(local.ravel(), minlength=len(rows) + 1)[1:]
            if not np.array_equal(counts, rows[:, 4]):
                raise ValueError("Clipped crown in export window")
            before = len(package.features)
            package.add(
                key,
                method,
                local,
                tr * rasterio.Affine.translation(sl[1].start, sl[0].start),
                3153,
                np.c_[x[index], y[index], rows[:, 3]],
                lambda tops: np.ones(len(tops), bool),
                a,
                b,
            )
            proposals = package.features[before:]
            if len(proposals) != len(rows):
                raise ValueError("Fragmented viewer region")
            for el in proposals:
                p = el["properties"]
                ident, _, _, _, _, _, parent = rows[p["label"] - 1]
                # The upper range names new children using independent sheet labels.
                label = original.get(ident, int(ident))
                p.update(
                    label=label,
                    local_id=f"{method}:{key}:{label}",
                    parent_label=original.get(parent),
                    sheet_id=int(ident),
                    parent_sheet_id=int(parent),
                    geometry_method=f"PGMaps {preset} watershed within original crown",
                )
        print(method, len(package.features), flush=True)
    package.save(dest)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("sheet", "refined", "native", "dest"):
        p.add_argument("--" + name, required=True, type=Path)
    run(**vars(p.parse_args()))
