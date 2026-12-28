"""Rebuild Plumas landscape data with public source crops, separate from the BC pipeline."""

import argparse
import base64
import gzip
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import rasterio
from landscape import calibrate, encode, sample, structure, vegetation, xy
from plumas import PROJECTS, SITES, crop
from scipy import ndimage as ndi

CENTER = (-121.23, 39.975)
COMPOSITES = {
    "2018": ("2018-07-24", "2018-07-19"),
    "2020": ("2020-06-23", "2020-07-13"),
    "2022": ("2022-07-13", "2022-06-28"),
}


def build(cache, out):
    urls = json.loads(Path(__file__).with_name("plumas-sources.json").read_text())

    def raster(key):
        path = cache / key
        if not path.exists():
            with urlopen(urls[key], timeout=120) as stream:
                path.write_bytes(stream.read())
        return rasterio.open(path)

    epochs = []
    for i, project in enumerate(PROJECTS):
        path = cache / f"surface{i}.npz"
        if not path.exists():
            z, t = structure(crop(project, CENTER, cache, radius=990, max_depth=10))
            np.savez(path, z=z, t=t)
        with np.load(path) as surf:
            epochs.append(
                {"ground": encode(np.rint(surf["z"] * 10), "<i2"), "trees": encode(surf["t"], "<i2")}
            )

    # Sentinel-2 L2A baseline 04.00 introduced a -1000 reflectance offset in 2022.
    def satellite(day, grid):
        with raster(day + ".tif") as src:
            a = sample(src, grid)
        rgb = (a[:, :, :3].astype(float) - (1000 if day >= "2022-01-25" else 0)) / 10000
        valid = (a[:, :, 4] > 0) & np.isin(a[:, :, 3], [4, 5, 6, 7])
        rgb = np.rint(np.sqrt(np.clip(rgb / 0.48, 0, 1)) * 255)
        return np.dstack((rgb, valid)).astype("u1")

    grid = xy(CENTER, np.arange(-960, 961, 8))
    check_grid = xy(CENTER, np.arange(-955, 960, 10))
    tiles = {}
    for name, site in SITES.items():
        tile = json.loads(gzip.decompress((out / (name + ".json.gz")).read_bytes()))
        tiles[name] = {"photo": {}, "infrared": [], "masks": [], "site": site}
        for i, year in enumerate(["2018", "2022", "2020"]):
            local = xy(site, np.arange(-99.5, 100))
            with raster(year + "-naip.tif") as src:
                photo = sample(src, local)
            assert photo[:, :, 4].all()
            tiles[name]["photo"][year] = encode(photo[:, :, :3])
            if i < 2:
                tiles[name]["infrared"].append(encode(photo[:, :, 3]))
                h = np.frombuffer(base64.b64decode(tile["scans"][i]["canopy"]), "<i2").reshape(200, 200)
                with raster("cover.tif") as src:
                    masks = vegetation(h, photo, src, local)
                print(name, year, masks["candidates"], masks["valid"], len(masks["cells"]))
                tiles[name]["masks"].append(masks)
    images = {}
    scores = []
    sparse = {}
    for year, (day, holdout) in COMPOSITES.items():
        with raster(year + "-naip.tif") as src:
            photo = src.read()[:4].astype(float)
            # Average the roughly 1 m aerial pixels before comparison at satellite scale.
            blurred = ndi.uniform_filter(photo, (1, 10, 10))

            def averaged(points, blurred=blurred):
                from landscape import to_degrees

                lon, lat = to_degrees.transform(*points)
                c, r = ~src.transform * (lon, lat)
                return blurred[:, r.astype(int), c.astype(int)].transpose(1, 2, 0)

            raw = averaged(grid)
            red, nir = raw[:, :, 0], raw[:, :, 3]
            # Optional sparse-crown illustration from local image response only.
            sparse[year] = encode(((nir - red) / np.maximum(nir + red, 1) < 0.18) & (red + nir >= 85))
            check = satellite(holdout, check_grid)
            np.save(cache / f"check-{year}.npy", check)
            adjusted, before, after = calibrate(
                averaged(check_grid), satellite(day, check_grid), check, raw[:, :, :3]
            )
            print(day, holdout, before, after)
            scores.append({"day": day, "holdout": holdout, "before": before, "after": after})
            images[year] = encode(adjusted)
    for day in [*[pair[0] for pair in COMPOSITES.values()], "2018-09-27", "2021-06-18", "2021-09-21"]:
        scene = satellite(day, grid)
        # Alpha zero is an explicit gap in the source.
        images[day] = encode(scene)
    dates = np.zeros((300, 280))
    errors = np.zeros_like(dates)
    for key in sorted(urls):
        if ".h08" not in key:
            continue
        with raster(key) as src:
            burn, error, qa, alpha = src.read()
            ok = (alpha > 0) & ((qa & 3) == 3) & (burn >= 182) & (burn <= 273) & (dates == 0)
            dates[ok] = burn[ok]
            errors[ok] = error[ok]
    fires = {
        "days": encode(dates, "<u2"),
        "error": encode(errors),
        "bounds": [-121.7, 39.7, -120.3, 40.9],
        "width": 280,
        "height": 300,
    }
    data = {
        "center": CENTER,
        "epochs": epochs,
        "sparse": sparse,
        "images": images,
        "tiles": tiles,
        "scores": scores,
        "fire": fires,
    }
    blob = json.dumps(data, separators=(",", ":"), allow_nan=False).encode()
    (out / "landscape.json.gz").write_bytes(gzip.compress(blob, mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(".lidar-work/plumas"))
    parser.add_argument("--output", type=Path, default=Path("public/data/lidar/plumas"))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    build(args.cache, args.output)
