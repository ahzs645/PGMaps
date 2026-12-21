"""BC expedition benchmark. Field IDs and BorFIT IDs are different namespaces."""

import argparse
import sys
from pathlib import Path

import laspy
import numpy as np
import pandas as pd
import rasterio
from pyproj import Transformer
from scipy import ndimage as nd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tree_registration import associate

SITES = ("EN22063", "EN22065", "EN22069", "EN22071")


def inventory(path):
    with path.open(encoding="utf-8") as f:
        for line in f:
            if line.startswith("*/"):
                break
        a = pd.read_csv(f, sep="\t")
    if (
        len(a.columns) < 18
        or "GPS" not in a.columns[3]
        or "DBH" not in a.columns[11]
        or "Tree height" not in a.columns[7]
    ):
        raise ValueError("Review the inventory dictionary before processing this version")
    a = a.iloc[:, [0, 1, 2, 3, 4, 7, 11, 13, 14, 17]].copy()
    a.columns = ["site", "stem", "species", "lat", "lon", "height", "dbh", "minor", "major", "date"]
    a = a[a.site.isin(SITES)].copy()
    if (
        a.duplicated(["site", "stem"]).any()
        or a[["lat", "lon", "species", "height"]].isna().any().any()
    ):
        raise ValueError("Incomplete or repeated field stem")
    return a


def lidar(path):
    p = laspy.read(path)
    xyz = p.xyz
    base = np.floor((xyz[:, :2].min(0) + xyz[:, :2].max(0)) / 2) - 13
    xy = xyz[:, :2] - base
    ground = p.Tree == 2
    if not ground.any():
        raise ValueError("Missing ground returns")
    # Reproduce the earlier BorFIT crop normalization. The manual labels
    # are used to summarize existing crowns, never as survey identities.
    grid = np.full((56, 56), np.inf)
    ix, iy = (xy[ground] * 2).astype(int).T
    np.minimum.at(grid, (iy, ix), xyz[ground, 2])
    dem = nd.gaussian_filter(
        grid[
            tuple(
                nd.distance_transform_edt(
                    ~np.isfinite(grid), return_distances=False, return_indices=True
                )
            )
        ],
        1.0,
    )
    h = xyz[:, 2] - nd.map_coordinates(dem, xy[:, ::-1].T * 2 - 0.5, order=1, mode="nearest")
    take = h >= 2
    xyz = xyz[take]
    z = h[take]
    ids = np.asarray(p.Tree[take], int)
    # Keep only the highest return per 15 cm cell for image sampling.
    a, b = np.floor((xyz[:, :2] - base) / 0.15).astype(int).T
    order = np.argsort(-z, kind="stable")
    top = order[np.unique(a[order] * 500 + b[order], return_index=True)[1]]
    sorted_rows = np.argsort(ids)
    groups = np.split(sorted_rows, np.cumsum(np.bincount(ids))[:-1])
    records = []
    for k, idx in enumerate(groups):
        if k < 3 or len(idx) < 30 or z[idx].max() < 5:
            continue
        high = z[idx].max()
        apex = xyz[idx[np.argmax(z[idx])], :2]
        xy = xyz[idx, :2]
        med = np.median(xy, axis=0)
        records.append(
            dict(
                crown=k,
                x=med[0],
                y=med[1],
                apex_x=apex[0],
                apex_y=apex[1],
                lidar_h=high,
                returns=len(idx),
                width=np.sqrt(np.var(xy, axis=0).sum()),
                vertical_sd=z[idx].std(),
            )
        )
    return pd.DataFrame(records), p.header.parse_crs(), xyz[top, :2], ids[top]


def sample_pixels(d, rows, cols):
    ok = (rows >= 0) & (rows < d.shape[1]) & (cols >= 0) & (cols < d.shape[2])
    x = d[:, rows[ok], cols[ok]]
    valid = x[6] == 65535
    n = valid.sum()
    return x[:6, valid].astype(float), n / max(len(rows), 1)


def describe(x):
    if x.shape[1] < 5:
        return {}
    result = {}
    for b, v in zip(["blue", "green", "red", "edge", "nir", "thermal"], x):
        for name, z in zip(["q25", "median", "q75"], np.percentile(v, [25, 50, 75])):
            result[b + "_" + name] = z
    for b, v in [("ndvi", x[2]), ("ndre", x[3])]:
        result[b] = np.median((x[4] - v) / np.maximum(1, x[4] + v))
    return result


def image_index(src, crs, xy):
    x, y = Transformer.from_crs(crs, src.crs, always_xy=True).transform(xy[:, 0], xy[:, 1])
    r, c = rasterio.transform.rowcol(src.transform, x, y)
    return np.asarray(r), np.asarray(c)


def field_pixels(root, field):
    rows = []
    for site, g in field.groupby("site"):
        path = root / "chips" / f"{site}_field.tif"
        if not path.exists():
            continue
        with rasterio.open(path) as src:
            d = src.read()
            ri, ci = image_index(src, 4326, g[["lon", "lat"]].to_numpy())
            for radius in [0.5, 1.0, 2.0]:
                n = int(np.ceil(radius / src.res[0]))
                y, x = np.mgrid[-n : n + 1, -n : n + 1]
                use = np.hypot(y, x) * src.res[0] <= radius
                for key, r, c in zip(g.stem, ri, ci):
                    for name, dx, dy in [
                        ("centre", 0, 0),
                        ("east", 2, 0),
                        ("west", -2, 0),
                        ("north", 0, 2),
                        ("south", 0, -2),
                    ]:
                        if name != "centre" and radius != 1:
                            continue
                        pix, coverage = sample_pixels(
                            d,
                            r + y[use] - round(dy / src.res[1]),
                            c + x[use] + round(dx / src.res[0]),
                        )
                        rows.append(
                            dict(
                                site=site,
                                stem=key,
                                radius=radius,
                                offset=name,
                                coverage=coverage,
                                **describe(pix),
                            )
                        )
    return pd.DataFrame(rows)


def link(survey, cloud, crs, plot):
    """Use location and height only. Rotations probe chance agreement."""
    eligible = survey[survey.height >= 5].reset_index(drop=True)
    x, y = Transformer.from_crs(4326, crs, always_xy=True).transform(
        eligible.lon.values, eligible.lat.values
    )
    X = np.c_[x, y, eligible.height]
    if not len(X) or cloud.empty:
        return [], []
    details = []
    scores = []
    for method, cols in [("median", ["x", "y"]), ("apex", ["apex_x", "apex_y"])]:
        Y = cloud[cols + ["lidar_h"]].to_numpy()
        centre = X[:, :2].mean(0)
        for radius in [1.0, 2.0, 3.0, 5.0]:
            counts = []
            for degrees in range(0, 360, 15):
                theta = np.deg2rad(degrees)
                a = X.copy()
                a[:, :2] = (X[:, :2] - centre) @ np.array(
                    [[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]]
                ) + centre
                choices = associate(a, Y, radius)
                counts.append(len(choices))
                if degrees == 0:
                    distinct = sum(j["distinct"] for j in choices)
                    for m in choices:
                        i = m["stem"]
                        j = m["candidate"]
                        details.append(
                            dict(
                                site=plot[:7],
                                plot=plot,
                                method=method,
                                radius=radius,
                                stem=eligible.stem.iloc[i],
                                crown=int(cloud.crown.iloc[j]),
                                distance=m["distance_m"],
                                height_error=m["dh_m"],
                                distinct=m["distinct"],
                                verified=False,
                            )
                        )
            scores.append(
                dict(
                    site=plot[:7],
                    plot=plot,
                    method=method,
                    radius=radius,
                    field=len(X),
                    crowns=len(Y),
                    paired=counts[0],
                    distinct=distinct,
                    rotation_mean=np.mean(counts[1:]),
                    rotation_max=max(counts[1:]),
                )
            )
    return scores, details


def run(root, out):
    out.mkdir(parents=True, exist_ok=True)
    field = inventory(root / "survey.tsv")
    field.to_csv(out / "field.csv", index=False)
    pix = field_pixels(root, field)
    if not pix.empty:
        pix[pix.offset != "centre"].to_csv(out / "offset_pixels.csv", index=False)
        pix = pix[pix.offset == "centre"]
    if not pix.empty:
        pix.merge(field, on=["site", "stem"], validate="many_to_one").to_csv(
            out / "gps_pixels.csv", index=False
        )
    tables = []
    scores = []
    links = []
    for path in sorted((root / "lidar").glob("EN*reference_plot_*_predicted.laz")):
        site = path.name[:7]
        if site not in SITES:
            continue
        num = path.name.split("_")[2].zfill(2)
        plot = site + "_" + num
        cloud, crs, xy, ids = lidar(path)
        if cloud.empty:
            continue
        cloud["plot"] = plot
        cloud["site"] = site
        if num == "00":
            sc, ln = link(field[field.site == site], cloud, crs, plot)
            scores.extend(sc)
            links.extend(ln)
        image = root / "chips" / f"{plot}.tif"
        cloud["available"] = image.is_file()
        if image.is_file():
            with rasterio.open(image) as src:
                d = src.read()
                r, c = image_index(src, crs, xy)
                extra = []
                for k in cloud.crown:
                    subset = ids == k
                    v, fraction = sample_pixels(d, r[subset], c[subset])
                    extra.append(
                        dict(
                            visible=int(subset.sum()),
                            coverage=fraction,
                            pixels=v.shape[1],
                            **describe(v),
                        )
                    )
                cloud = pd.concat([cloud, pd.DataFrame(extra)], axis=1)
        cloud["epsg"] = crs.to_epsg()
        tables.append(cloud)
    if not tables:
        raise ValueError("No BC LAZ reference files")
    a = pd.concat(tables, ignore_index=True)
    if "coverage" in a:
        a["usable"] = (a.coverage >= 0.8) & (a.pixels >= 5)
    else:
        a["usable"] = False
    a.to_csv(out / "crown_pixels.csv", index=False)
    info = a.groupby(["site", "plot"]).agg(
        crowns=("crown", "size"), usable=("usable", "sum"), image=("available", "first")
    )
    info.to_csv(out / "coverage.csv")
    print(info.to_string())
    pd.DataFrame(scores).to_csv(out / "association.csv", index=False)
    pd.DataFrame(links).to_csv(out / "tentative.csv", index=False)
    if scores:
        print(
            pd.DataFrame(scores)
            .groupby(["method", "radius"])[["field", "paired", "distinct", "rotation_mean"]]
            .sum()
        )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    run(args.root, args.out)
