"""Evaluate crown spectra against IDTReeS 2020 v2 field-linked polygons.

Use the train/ directory from doi:10.5281/zenodo.3934932. No competition
test labels are required. Features are remote-sensing measurements only.
"""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
import shapefile
import shapely as sh
from calibrate import detect
from rasterio.features import geometry_mask
from rasterio.transform import array_bounds
from scipy.sparse.csgraph import connected_components
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import f1_score
from sklearn.model_selection import GroupKFold


def crown_features(rgb, height, spectra, mask, factor=10):
    """RGB pixels per metre are given by factor. Height and spectra use a 1 m grid."""
    h, w = height.shape
    if (
        mask.shape != (h * factor, w * factor)
        or rgb.shape != (3, *mask.shape)
        or spectra.shape[1:] != (h, w)
    ):
        raise ValueError("Expected co-registered fine RGB and 1 m grids")
    coarse = mask.reshape(h, factor, w, factor).mean((1, 3))
    if not coarse.any():
        return {}
    cells = coarse >= min(0.5, coarse.max())
    values = height[cells]
    low = rgb.reshape(3, h, factor, w, factor).mean((2, 4))[:, cells]
    high = rgb[:, mask]
    bands = spectra[:, cells]
    if not all(np.isfinite(v).all() for v in [low, high, bands, values]):
        return {}
    f = {
        "ch_area": mask.sum() * (1 / factor**2),
        "ch_sd": values.std(),
        "ch_h": values.max(),
        "ch_mean": values.mean(),
    }
    for typ, x in [("m", low), ("fine", high)]:
        # Absolute and normalized colour separate illumination from chromaticity.
        z = np.vstack((x, x / np.maximum(x.sum(0), 1)))
        for j, v in enumerate(z):
            for stat, val in zip(
                ("mean", "sd", "q10", "q90"), [v.mean(), v.std(), *np.percentile(v, [10, 90])]
            ):
                f[f"{typ}_{j}_{stat}"] = val
    med = np.median(bands, axis=1)
    f.update({f"hs_{i}": v for i, v in enumerate(med / max(1, np.linalg.norm(med)))})
    return f


def groups(boxes, pieces):
    # Hold out nearby chips together. A crown clipped by a chip edge must never
    # appear in two folds, even if only its larger polygon is used for features.
    bounds = np.array(list(boxes.values()))
    p = pieces.copy()
    for v in p.groupby("indvdID").rsFile.unique():
        if not set(v).issubset(boxes):
            raise ValueError("Crown refers to an unknown raster")
    sep = np.maximum(
        0,
        np.maximum(
            bounds[:, None, :2] - bounds[None, :, 2:], bounds[None, :, :2] - bounds[:, None, 2:]
        ),
    )
    adjacent = np.linalg.norm(sep, axis=2) < 10
    indexes = {k: i for i, k in enumerate(boxes)}
    for v in p.groupby("indvdID").rsFile.unique():
        ix = [indexes[k] for k in v]
        adjacent[np.ix_(ix, ix)] = True
    ids = connected_components(adjacent, directed=False)[1]
    return dict(zip(boxes, ids))


def extract(root):
    key = pd.read_csv(root / "Field/itc_rsFile.csv")
    field = pd.read_csv(root / "Field/train_data.csv")
    # Retain one observation per tree. Multiple boles are not extra crowns.
    field = field[field.plantStatus.str.startswith("Live", na=False)].copy()
    if (field.groupby("indvdID").taxonID.nunique() > 1).any():
        raise ValueError("Conflicting taxon labels")
    field = field.sort_values("stemDiameter", ascending=False).drop_duplicates("indvdID")
    geom = {}
    for path in sorted((root / "ITC").glob("train_*.shp")):
        with shapefile.Reader(str(path)) as src:
            for rec in src.iterShapeRecords():
                k = (rec.record.indvdID, rec.record.id)
                geom.setdefault(k, []).append(
                    sh.make_valid(sh.geometry.shape(rec.shape.__geo_interface__))
                )
    boxes = {}
    samples = []
    for name, part in key.groupby("rsFile"):

        def read(which):
            with rasterio.open(root / "RemoteSensing" / which / name) as src:
                return (
                    src.read(masked=True).astype("float32").filled(np.nan),
                    src.transform,
                    src.crs,
                )

        rgb, tr, crs = read("RGB")
        ch, tc, cc = read("CHM")
        hs, ts, cs = read("HSI")
        if not (tc == ts and crs == cc == cs and (tr * tr.scale(10, 10)).almost_equals(tc)):
            raise ValueError("Misregistered inputs for " + name)
        xy = array_bounds(*ch.shape[1:], tc)
        boxes[name] = xy
        box = sh.box(*xy)
        # All peaks are located before looking at any reference polygons.
        peaks = {s: detect(ch[0], tc.c + 0.5, tc.f - 0.5, s)[0] for s in [0.4, 0.75, 1.0]}
        for row in part.itertuples():
            poly = sh.union_all(geom[(row.indvdID, row.id)]).intersection(box)
            if poly.area <= 0:
                continue
            mask = geometry_mask([poly.__geo_interface__], rgb.shape[1:], tr, invert=True)
            attrs = crown_features(rgb, ch[0], hs, mask)
            if not attrs:
                continue
            for s, p in peaks.items():
                attrs[f"hits_{s}"] = int(sh.contains_xy(poly, p.x.to_numpy(), p.y.to_numpy()).sum())
            samples.append(dict(indvdID=row.indvdID, chip=name, **attrs))
    a = pd.DataFrame(samples)
    a["group"] = a.chip.map(groups(boxes, key))
    # Use the largest visible fragment as a repeatable measurement unit.
    a = a.sort_values(["ch_area", "chip"], ascending=[False, True]).drop_duplicates("indvdID")
    return a.merge(
        field[["indvdID", "siteID", "taxonID", "canopyPosition", "height"]], validate="one_to_one"
    )


def evaluate(a, out, fine="rgb_10cm"):
    out.mkdir(parents=True, exist_ok=True)
    features = {
        "structure": ("ch_",),
        "rgb_1m": ("ch_", "m_"),
        fine: ("ch_", "fine_"),
    }
    contrasts = [(fine, "rgb_1m")]
    if any(col.startswith("hs_") for col in a):
        features.update(spectrum=("ch_", "hs_"), combined=("ch_", "fine_", "hs_"))
        contrasts.extend([("spectrum", fine), ("combined", "spectrum")])
    if a.group.nunique() < 5:
        raise ValueError("Need at least five independent groups")
    for name in ["prior", *features]:
        a[name] = pd.Series(index=a.index, dtype="object")
    for k, (train, test) in enumerate(GroupKFold(5).split(a, groups=a.group)):
        b = a.iloc[train]
        c = a.iloc[test]
        if set(b.indvdID) & set(c.indvdID):
            raise ValueError("Repeated identities across folds")
        a.loc[c.index, "fold"] = k
        modes = b.groupby("siteID").taxonID.agg(lambda v: v.mode().iloc[0])
        a.loc[c.index, "prior"] = c.siteID.map(modes).fillna(b.taxonID.mode().iloc[0])
        for name, prefix in features.items():
            cols = [col for col in a if col.startswith(prefix)]
            model = ExtraTreesClassifier(
                n_estimators=180, max_features="sqrt", min_samples_leaf=2, random_state=92
            )
            a.loc[c.index, name] = model.fit(b[cols], b.taxonID).predict(c[cols])
    rows = []
    for site, b in [("All", a), *a.groupby("siteID")]:
        for name in ["prior", *features]:
            rows.append(
                dict(
                    site=site,
                    model=name,
                    n=len(b),
                    groups=b.group.nunique(),
                    correct=(b[name] == b.taxonID).sum(),
                    accuracy=(b[name] == b.taxonID).mean(),
                    macro_f1=f1_score(
                        b.taxonID,
                        b[name],
                        labels=sorted(b.taxonID.unique()),
                        average="macro",
                        zero_division=0,
                    ),
                )
            )
    # Paired resampling by geographic group, keeping all crowns from a chip together.
    diffs = []
    for model, base in contrasts:
        d = (a[model] == a.taxonID).astype(int) - (a[base] == a.taxonID).astype(int)
        g = d.groupby(a.group).agg(["sum", "size"]).to_numpy()
        draws = np.random.default_rng(82).integers(len(g), size=(10000, len(g)))
        x = g[draws].sum(axis=1)
        lo, hi = np.percentile(100 * x[:, 0] / x[:, 1], [2.5, 97.5])
        diffs.append(
            dict(model=model, reference=base, delta_pp=100 * d.mean(), lower_pp=lo, upper_pp=hi)
        )
    pd.DataFrame(diffs).to_csv(out / "differences.csv", index=False)
    scores = pd.DataFrame(rows)
    scores.to_csv(out / "species_scores.csv", index=False)
    a[
        [
            "indvdID",
            "siteID",
            "group",
            "fold",
            "chip",
            "taxonID",
            "prior",
            *features,
            "canopyPosition",
            "height",
            "hits_0.4",
            "hits_0.75",
            "hits_1.0",
        ]
    ].to_csv(out / "species_folds.csv", index=False)
    # Footprint hit rates are diagnostics. Intersecting crowns can contain the same peak.
    z = a[a.height > 10]
    rows = []
    for label, v in [("All", z), *z.groupby("canopyPosition")]:
        for sigma in [0.4, 0.75, 1.0]:
            n = v[f"hits_{sigma}"]
            rows.append(
                dict(
                    position=label,
                    sigma=sigma,
                    trees=len(v),
                    hit=(n > 0).sum(),
                    multiple=(n > 1).sum(),
                )
            )
    pd.DataFrame(rows).to_csv(out / "crown_hits.csv", index=False)
    print(scores.round(3).to_string(index=False))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("train", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    evaluate(extract(args.train), args.out)
