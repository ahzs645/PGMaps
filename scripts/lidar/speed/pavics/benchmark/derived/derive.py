"""On-demand native grid derivatives for a BEM and CHM pair. No persistent derivative cache."""

import argparse
from io import BytesIO
from pathlib import Path

from products import Products, gdal, np


def render(folder, window):
    product = Products(folder)
    results = product.window(*window)
    x, y, _, _ = window
    output = BytesIO()
    np.savez_compressed(
        output,
        **results,
        epsg=3153,
        transform=(product.gt[0] + x, 1, 0, product.gt[3] - y, 0, -1),
    )
    return output.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "folder", type=Path, help="Directory containing aligned bem.tif and chm.tif"
    )
    parser.add_argument(
        "window", type=int, nargs=4, help="Column row width height, in pixels"
    )
    parser.add_argument("output", type=Path, help="New .npz file to create")
    args = parser.parse_args()
    if args.output.suffix != ".npz":
        parser.error("Choose a new .npz file")
    gdal.UseExceptions()
    payload = render(args.folder, args.window)
    with args.output.open("xb") as stream:
        stream.write(payload)
