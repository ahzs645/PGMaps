"""Check a selected tile's decoded arrays, then rasterize the same in-memory points twice."""

import argparse
import json
from pathlib import Path

import numpy as np
import tile_products

from compare import compare, load
from rust_points import make_reader


def main():
    p = argparse.ArgumentParser()
    p.add_argument("raw", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--rust", type=Path, required=True)
    p.add_argument("--tile", help="Defaults to the tile with the most returns")
    args = p.parse_args()
    args.output.mkdir()
    rows = load(Path("manifest.json"))
    name = args.tile or max(rows, key=lambda n: int(rows[n]["points"]))
    row = rows[name]
    path = str(args.raw / row["filename"])
    a = tile_products.read_points(path)
    b = make_reader(args.rust)(path)
    if a[:2] != b[:2] or a[-1] != b[-1] or a[-1] != int(row["points"]):
        raise ValueError("Header mismatch")
    for kind, x, y in zip(("x", "y", "z", "ground"), a[2:6], b[2:6]):
        if x.dtype != y.dtype or not np.array_equal(x, y):
            raise ValueError(f"Packed {kind} differs")
    del b
    result = dict(tile=name, input=a[-1], kept=len(a[2]), arrays_equal=True)
    print(result, flush=True)
    borders = [Path("borders") / (t + ".npz") for t in row["near"]]
    for folder in ("first", "second"):
        tile_products.products(a, args.output / folder, name, borders)
    result["repeat"] = compare({name: row}, args.output / "first", args.output / "second")
    (args.output / "repeat.json").write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
