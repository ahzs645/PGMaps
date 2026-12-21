"""Build display-only BorFIT plot layers from check_imagery_peaks outputs.

Read the three dataset credits in docs/lidar-crown-search.md. Reproject
and stretch for the web maps only. Analysis uses the original 16-bit bands.
"""

import argparse
import json
from pathlib import Path

import laspy
import numpy as np
import rasterio
from check_recovery import match
from PIL import Image
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject


def render(folder, results, out):
    out.mkdir(exist_ok=True, parents=True)
    layers = []
    for file in sorted(results.glob("EN*-5.npz")):
        key = file.stem[:-2]
        v = np.load(file)
        c = v["centre"]
        site, plot = key.split("_")
        laz = next(
            p
            for p in (folder / "lidar").glob(site + "reference_plot_*")
            if p.name.split("_")[2].zfill(2) == plot
        )
        with laspy.open(laz) as f:
            crs = f.header.parse_crs()
        ll = Transformer.from_crs(crs, 4326, always_xy=True)

        def xy(x, y, ll=ll, c=c):
            return [round(a, 8) for a in ll.transform(c[0] + x, c[1] + y)]

        with rasterio.open(folder / "chips" / (key + ".tif")) as src:
            arr = np.zeros((5, 480, 480), dtype="uint16")
            for a, i in zip(arr, [3, 2, 1, 5, 7], strict=True):
                reproject(
                    rasterio.band(src, i),
                    a,
                    dst_crs=crs,
                    dst_transform=from_origin(c[0] - 12, c[1] + 12, 0.05, 0.05),
                    resampling=Resampling.nearest,
                )
            mask = arr[-1] == 65535
            for name, bands in [("rgb", [0, 1, 2]), ("nir", [3, 0, 1])]:
                rgb = np.zeros((480, 480, 4), dtype="uint8")
                if mask.any():
                    for k, band in enumerate(bands):
                        low, high = np.percentile(arr[band][mask], [1, 99.5])
                        rgb[:, :, k] = np.clip(
                            255 * (arr[band].astype(float) - low) / max(1, high - low),
                            0,
                            255,
                        )
                    rgb[:, :, 3] = mask * 255
                Image.fromarray(rgb).save(out / f"{key}-{name}.webp", quality=80)

        def pts(q, matched):
            return [
                [*xy(x, y), round(h, 2), int(i in matched)]
                for i, (x, y, h) in enumerate(q)
            ]

        i, j = match(v["first"], v["ref"], 1, 3)
        remaining = np.delete(v["ref"], j, axis=0)
        a, b = match(v["extra"], remaining, 1, 3)
        ref = np.r_[v["ref"][j], remaining[b], np.delete(remaining, b, axis=0)]
        layers.append(
            {
                "id": key,
                "corners": [
                    xy(x, y) for x, y in [(-12, 12), (12, 12), (12, -12), (-12, -12)]
                ],
                "centre": xy(0, 0),
                "percent": round(100 * mask.mean()),
                "first": pts(v["first"], i),
                "extra": pts(v["extra"], a),
                "fine": int(v["fine"]),
                "ref": pts(ref, range(len(j) + len(b))),
            }
        )
    (out / "plots.txt").write_text(json.dumps(layers, separators=(",", ":")) + "\n")
    print([(p["id"], p["percent"]) for p in layers])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ["expedition", "results", "output"]:
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    render(args.expedition, args.results, args.output)
