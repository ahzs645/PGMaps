"""Build the locator grid for PGMaps from the legal order's Map 2 WFS pages.
All inputs and large intermediate grids stay outside the repository. See README.md.
"""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import rasterio.features
from affine import Affine

RES = 25
X, Y = 825000, 1375000
W, H = 23000, 20000
TRANSFORM = Affine(RES, 0, X, 0, -RES, Y)
PLAN = "Prince George Timber Supply Area (TSA) Legal Order - Landscape Biodiversity Objective Order - Extent"
DISTRICTS = {"DPG": "Prince George", "DVA": "Vanderhoof", "DJA": "Fort St. James"}


def main():
    rows = []
    for p in Path(sys.argv[1]).glob("pg-*.json.gz"):
        with gzip.open(p) as f:
            for feat in json.load(f)["features"]:
                props = feat["properties"]
                assert props["STRGC_LAND_RSRCE_PLAN_NAME"] == PLAN
                fields = {
                    props[f"LEGAL_FEAT_ATRB_{i}_NAME"]: (
                        props[f"LEGAL_FEAT_ATRB_{i}_VALUE"] or ""
                    ).strip()
                    for i in range(1, 7)
                }
                name = fields["NDZ_NAME"]
                if fields["NDZ_SUB"]:
                    name += " - " + fields["NDZ_SUB"]
                key = (DISTRICTS[fields["ORG_CODE"]], fields["UNIT_IDENT"], name)
                rows.append((props["OBJECTID"], key, feat["geometry"]))
    assert len(set(i for i, k, g in rows)) == len(rows) == 1930
    dates = json.loads(Path("geodates.json").read_text())
    assert len(dates) == len(rows)
    assert {r["OBJECTID"] for r in dates} == {i for i, _, _ in rows}
    for r in dates:
        assert r["LEGALIZATION_DATE"] == "2004-10-20Z"
        assert r["GIS_CHANGE_DATE"] == "2009-01-01Z"
        assert r["LAST_AMENDMENT_DATE"] is None
    keys = sorted(set(k for i, k, g in rows))
    assert len(keys) < 255
    # One centre per grid cell. A shared boundary is attributed only once.
    grid = rasterio.features.rasterize(
        ((g, keys.index(k) + 1) for i, k, g in sorted(rows)),
        out_shape=(H, W),
        transform=TRANSFORM,
        dtype="uint8",
    )
    assert (
        not grid[:100].any()
        and not grid[-100:].any()
        and not grid[:, :100].any()
        and not grid[:, -100:].any()
    )
    np.save("zones.npy", grid)
    Path("zones.json").write_text(json.dumps(keys))
    print(len(keys), "Map 2 combinations", np.count_nonzero(grid) / 16, "ha")
    # Rows of [exclusive end column, unit index + 1]. Code 0 means outside.
    with open("rows.bin", "wb") as f:
        for row in grid:
            end = np.r_[np.flatnonzero(row[:-1] != row[1:]) + 1, W]
            pair = np.empty((len(end), 2), dtype="<u2")
            pair[:, 0] = end
            pair[:, 1] = row[end - 1]
            f.write(pair.tobytes())


if __name__ == "__main__":
    main()
