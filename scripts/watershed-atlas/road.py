"""Run two hypothetical road designs on a native 1 m crop of the Graham Lake reference terrain."""

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import rasterio
from catalogue import digest
from graham import mosaic
from rasterio.windows import Window, transform


def run(folder, output, download):
    z, affine = mosaic(folder, download)
    # EPSG:3157. Leave room for the upslope search, cross sections and corridor tile edges.
    window = Window(400, 250, 1200, 1000)
    crop = z[window.toslices()].astype("<f4")
    projected = transform(window, affine)
    output.mkdir(exist_ok=True, parents=True)
    tif = output / "graham-road-ground.tif"
    with rasterio.open(
        tif,
        "w",
        driver="GTiff",
        width=window.width,
        height=window.height,
        count=1,
        crs="EPSG:3157",
        transform=projected,
        dtype="float32",
        nodata=-9999,
        compress="deflate",
    ) as dst:
        dst.write(np.nan_to_num(crop, nan=-9999), 1)
    with tempfile.TemporaryDirectory(dir=output) as directory:
        path = Path(directory)
        crop.tofile(path / "dem.f32")
        metadata = {
            "width": window.width,
            "height": window.height,
            "origin": projected * (0.5, 0.5),
            "sha256": digest(tif),
        }
        (path / "grid.json").write_text(json.dumps(metadata))
        subprocess.run(
            ["node", "--import", "tsx", str(Path(__file__).with_suffix(".ts")), str(path), str(output)],
            check=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    run(args.folder, args.output, args.download)
