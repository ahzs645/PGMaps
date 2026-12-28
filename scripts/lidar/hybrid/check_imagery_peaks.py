"""Second-pass localization on northern BC BorFIT and multispectral crops.

Requires the BC expedition replay (lidar, chips, results/crown_pixels.csv).
Only xyz and georeferencing enter elevation and image peak generation. The
reference crown file is read afterwards. Threshold 5 is a separate diagnostic.
"""

import argparse
from pathlib import Path

import laspy
import numpy as np
import pandas as pd
import rasterio
from calibrate import detect
from check_recovery import match, select
from pyproj import Transformer
from scipy import ndimage as nd


def filled(z):
    return z[
        tuple(
            nd.distance_transform_edt(
                ~np.isfinite(z), return_distances=False, return_indices=True
            )
        )
    ]


def observations(path, chip):
    las = laspy.read(path)
    p = las.xyz
    centre = (p[:, :2].min(0) + p[:, :2].max(0)) / 2
    rel = p[:, :2] - centre
    j, i = np.floor((rel + 15) * 4).astype(int).T
    ground = np.full((30, 30), np.nan)
    np.fmin.at(ground, (i // 4, j // 4), p[:, 2])
    dem = nd.gaussian_filter(nd.percentile_filter(filled(ground), 20, 3), 1)
    h = p[:, 2] - nd.map_coordinates(
        dem, (rel[:, ::-1].T + 14.5), order=1, mode="nearest"
    )
    z = np.full((120, 120), np.nan)
    np.fmax.at(z, (i, j), h)
    z = z[::-1]
    y, x = np.indices(z.shape)
    coords = np.stack([(x + 0.5) / 4 - 15, 15 - (y + 0.5) / 4], axis=2)
    with rasterio.open(chip) as f:
        tr = Transformer.from_crs(las.header.parse_crs(), f.crs, always_xy=True)
        a, b = tr.transform(coords[:, :, 0] + centre[0], coords[:, :, 1] + centre[1])
        c, r = (~f.transform) * (a, b)
        indices = [r - 0.5, c - 0.5]
        mask = f.read(7) == 65535

        def band(k):
            data = nd.gaussian_filter(
                np.where(mask, f.read(k), 0).astype(float), 0.095 / f.res[0]
            )
            return nd.map_coordinates(data, indices, order=1)

        blue, green, red, nir = [band(k) for k in [1, 2, 3, 5]]
        valid = (
            nd.map_coordinates(
                nd.minimum_filter(mask.astype("B"), 11), indices, order=0
            )
            > 0
        )
        rgb = (blue + green + red) / 3
        vegetated = (nir - red) / np.maximum(nir + red, 1) > 0.25
    return centre, z, coords, rgb, nir, valid, vegetated


def methods(obs, threshold):
    _, z, xy, rgb, nir, valid, vegetated = obs
    grid = np.fmax.reduce(np.fmax.reduce(z.reshape(30, 4, 30, 4), axis=3), axis=1)
    c, _ = detect(grid, -14.5, 14.5, min_height=threshold)
    first = c[["x", "y", "h"]].to_numpy()

    def local_maxima(v, mask, height):
        smooth = nd.gaussian_filter(np.where(mask, v, 0), 1.15)
        k = (nd.maximum_filter(smooth, 5) == smooth) & mask & (height > threshold)
        order = np.argsort(-smooth[k], kind="stable")
        return np.c_[xy[k], height[k]][order]

    height = nd.maximum_filter(np.nan_to_num(z), 3)
    fine = local_maxima(z, np.isfinite(z), height)
    visible = local_maxima(rgb, valid, height)
    infrared = local_maxima(nir, valid & vegetated, height)
    combined = select(fine, first, np.inf, 1)
    plus = select(infrared, np.vstack([first, combined]), np.inf, 1)
    return first, {
        "Original": np.empty((0, 3)),
        "Fine LiDAR": combined,
        "RGB": select(visible, first, np.inf, 1),
        "NIR + vegetation": select(infrared, first, np.inf, 1),
        "Fine + NIR": np.vstack([combined, plus]),
    }


def run(folder, output):
    rows = []
    output.mkdir(parents=True, exist_ok=True)
    for path in sorted((folder / "lidar").glob("*reference_plot_*_predicted.laz")):
        plot = path.name.split("reference")[0] + "_" + path.name.split("_")[2].zfill(2)
        obs = observations(path, folder / "chips" / (plot + ".tif"))
        for threshold in [5, 10]:
            first, cases = methods(obs, threshold)
            table = pd.read_csv(folder / "results/crown_pixels.csv")
            ref = table.loc[
                (table["plot"] == plot) & (table.lidar_h > threshold),
                ["apex_x", "apex_y", "lidar_h"],
            ].to_numpy()
            ref[:, :2] -= obs[0]
            a, b = match(first, ref, 1, 3)
            pending = np.delete(ref, b, axis=0)
            for name, added in cases.items():
                i, _ = match(added, pending, 1, 3)
                rows.append(
                    {
                        "plot": plot,
                        "minimum": threshold,
                        "method": name,
                        "reference": len(ref),
                        "original": len(first),
                        "base": len(a),
                        "extra": len(added),
                        "matched": len(i),
                    }
                )
                if name == "Fine + NIR":
                    np.savez_compressed(
                        output / (plot + "-" + str(threshold) + ".npz"),
                        centre=obs[0],
                        first=first,
                        extra=added,
                        matches=i,
                        ref=ref,
                        fine=len(cases["Fine LiDAR"]),
                    )
    df = pd.DataFrame(rows)
    df.to_csv(output / "imagery-by-plot.csv", index=False)
    a = df.drop(columns="plot").groupby(["minimum", "method"], sort=False).sum()
    a["F1"] = 2 * (a.base + a.matched) / (a.reference + a.original + a.extra)
    a.to_csv(output / "imagery.csv")
    print(a.round(3).to_string())


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("expedition", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    run(args.expedition, args.output)
