"""Pack reduced public BC raster samples and a fitted, coordinate-free donor model.
Use with the expanded BC replay folder. Only the approved public examples go in the web bundle.
"""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
from shapely.geometry import box, shape
from sklearn.ensemble import ExtraTreesRegressor
from sklearn.linear_model import Ridge

DEST = (
    Path(__file__).resolve().parents[3]
    / "src/pages/dev-lidar/inventory/property/inputs"
)


def save(name, data):
    raw = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
    (DEST / (name + ".gz")).write_bytes(gzip.compress(raw, mtime=0))


def model(folder):
    from calibrate import aba, design, itc, targets
    from inventory import expanded_calibration

    plots, stems, links = expanded_calibration(folder)
    x = plots[aba + itc].to_numpy()
    y = plots[targets].to_numpy()
    forest = ExtraTreesRegressor(
        n_estimators=160, max_features=0.8, min_samples_leaf=1, random_state=125
    ).fit(x, y / np.maximum(y.std(0), 0.001))
    trees = []
    for estimator in forest.estimators_:
        t = estimator.tree_
        leaf = estimator.apply(x)
        trees.append(
            [
                [int(f), round(float(t.threshold[i]), 9), int(t.children_right[i])]
                if f >= 0
                else [-1, *np.flatnonzero(leaf == i).tolist()]
                for i, f in enumerate(t.feature)
            ]
        )
    donors = []
    for i, p in enumerate(plots.itertuples()):
        rows = stems[stems.site == p.site]
        assert (rows.sph == 1).all()
        donors.append(
            {
                "ha": p.ha,
                "features": x[i].tolist(),
                "totals": [
                    *y[i].tolist(),
                    float(rows.unlinked.sum() / p.ha),
                    float(rows.unlinkedS.sum() / p.ha),
                ],
                "stems": rows[["HEIGHT", "DBH", "SPECIES", "merch"]].values.tolist(),
            }
        )
    log = np.log(links.DBH)
    fit = Ridge(alpha=1.0).fit(design(links), log)
    save(
        "forest",
        {
            "donors": donors,
            "trees": trees,
            "sd": x.std(0).tolist(),
            "min": x.min(0).tolist(),
            "max": x.max(0).tolist(),
            "diameter": [
                fit.intercept_,
                *fit.coef_.tolist(),
                np.exp(log - fit.predict(design(links))).mean(),
            ],
            "limits": [
                links.h.min(),
                links.h.max(),
                links.area.min().item(),
                links.area.max().item(),
            ],
        },
    )


def sample(folder, name):
    # Input pairs are resampled to a common, north-up 1 m BC Albers grid.
    data = np.load(folder / (name + ".npz"))
    x, y = map(int, data["xy"])
    size = 180
    extent = box(x - size, y - size, x + size, y + size)
    z = data["h"] - data["d"]
    assert z.shape == (360, 360)
    valid = np.isfinite(z) & (z >= -1) & (z <= 80)

    def cm(values):
        return (
            np.where(np.isfinite(values), np.rint(100 * values), -999999)
            .astype(int)
            .ravel()
            .tolist()
        )

    stands = []
    for f in json.loads((folder / (name + ".vri.json")).read_text())["features"]:
        g = shape(f["geometry"]).intersection(extent)
        if not g.area:
            continue
        p = f["properties"]
        mix = {
            p[f"SPECIES_CD_{i}"]: p[f"SPECIES_PCT_{i}"]
            for i in range(1, 7)
            if p[f"SPECIES_CD_{i}"] and p[f"SPECIES_PCT_{i}"]
        }
        biomass = [
            p[k + "_BIOMASS_PER_HA"]
            for k in ("WHOLE_STEM", "BRANCH", "BARK", "FOLIAGE")
        ]
        stands.append(
            {
                "id": str(p["FEATURE_ID"]),
                "mix": mix,
                "zone": p["BEC_ZONE_CODE"],
                "age": p["PROJ_AGE_1"],
                "height": p["PROJ_HEIGHT_1"],
                "closure": p["CROWN_CLOSURE"],
                "year": p["REFERENCE_YEAR"],
                "basal": p["BASAL_AREA"],
                "live": p["VRI_LIVE_STEMS_PER_HA"],
                "dead": p["VRI_DEAD_STEMS_PER_HA"],
                "biomass": sum(biomass) if None not in biomass else None,
                "polygons": [g.__geo_interface__["coordinates"]]
                if g.geom_type == "Polygon"
                else g.__geo_interface__["coordinates"],
            }
        )
    save(
        name,
        {
            "x": x - size,
            "y": y + size,
            "width": 360,
            "height": 360,
            "sources": data["url"].tolist(),
            "ground": cm(data["d"]),
            "canopy": cm(np.where(valid, z.clip(0), np.nan)),
            "stands": stands,
        },
    )


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--replay", type=Path)
    args.add_argument("--examples", type=Path)
    cfg = args.parse_args()
    DEST.mkdir(exist_ok=True)
    if cfg.replay:
        model(cfg.replay)
    if cfg.examples:
        for site in ("quesnel", "thompson", "omineca"):
            sample(cfg.examples, site)
