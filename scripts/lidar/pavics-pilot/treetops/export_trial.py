"""Rebuild the 3 m city trial in a separate folder only after the five folds agree."""

import json
import os
import subprocess
import sys
from pathlib import Path
from time import perf_counter as clock

import numpy as np
import pyarrow.parquet as pq

from accuracy import blocks, crown_check, edges, metrics, pairs, positions, trees
from maps import canopy, crown_table, load_band, municipal, read
from native import delineate, detect
from species import compare


def export(root):
    stats = read("accuracy.json")
    chosen = "variable3_mask"
    if not all(row["choice"] == chosen for row in stats["folds"]):
        raise ValueError("These samples no longer agree on the 3 m masked trial")
    target = stats["trials"][chosen]
    total = clock()
    c, grid = canopy(root)
    city = municipal(root, grid, c.shape)
    exclusion = load_band("exclusions.tif", grid, c.shape)
    previous = load_band("adaptive.tif", grid, c.shape)
    base = load_band(root / "city/treetops.tif", grid, c.shape)
    x, y, names = trees()
    locations = positions(x, y, grid, city, base)
    result = {"input_s": clock() - total}
    t = clock()
    mask = detect(c, 3.0, True)
    result["adaptive_s"] = clock() - t
    assert np.array_equal((mask == 1) & (c >= 5), previous == 1)
    assert np.array_equal(mask == 2, previous == 2)
    del base, previous
    t = clock()
    mask[(mask == 1) & (exclusion != 0)] = 0
    result["exclusions_s"] = clock() - t
    graphs = [edges(pos, city, mask) for pos in locations]
    valid = locations[0][-1]
    for key, radius in (("m2_5", 2.5), ("m5", 5)):
        assert metrics(graphs, locations, valid, radius) == target[key]
    tree, cells = pairs(graphs[0], valid, 2.5)
    # All seeds including those outside the city participate at the boundary.
    out = Path("selected")
    out.mkdir(exist_ok=False)
    os.chdir(out)
    t = clock()
    c[exclusion != 0] = np.nan
    labels = delineate(c, mask)
    result["grow_s"] = clock() - t
    print(result, flush=True)
    t = clock()
    result.update(crown_table(labels, mask, c, city, grid))
    result["widths_table_s"] = clock() - t
    assert result["crowns"] == target["n"]
    table = pq.read_table("crowns.parquet", use_threads=False)
    area = np.zeros(int(labels.max()) + 1, "i4")
    area[table["crown_id"].to_numpy()] = table["area_m2"].to_numpy()
    result["containment"] = crown_check(labels, locations, area > 0)
    np.savez(
        "paired.npz",
        cells=cells,
        trees=tree,
        names=names[tree],
        groups=blocks(x, y)[tree],
        area=area[labels.ravel()[cells]],
    )
    t = clock()
    # Retain the arrays until the isolated TIFF writer has read back
    # every window. No partially closed file is accepted as a checkpoint.
    np.save("labels.npy", labels, allow_pickle=False)
    np.save("treetops.npy", mask, allow_pickle=False)
    del labels, c, mask, city
    print("Writing and checking rasters", flush=True)
    subprocess.run(
        [
            sys.executable,
            "-B",
            str(Path(__file__).resolve().with_name("raster_check.py")),
            str(root),
        ],
        check=True,
    )
    result["labels_bytes"] = Path("labels.tif").stat().st_size
    result["peaks_bytes"] = Path("treetops.tif").stat().st_size
    for name in ("labels.npy", "treetops.npy"):
        Path(name).unlink()
    result["raster_export_s"] = clock() - t
    t = clock()
    print("Writing GeoParquet", flush=True)
    import geopandas as gp

    points = gp.points_from_xy(
        table["x_m"].to_numpy(), table["y_m"].to_numpy(), crs=3153
    )
    frame = gp.GeoDataFrame(table.drop(["x_m", "y_m"]).to_pandas(), geometry=points)
    path = Path("treetops.parquet")
    frame.to_parquet(path, index=False, compression="zstd", row_group_size=200000)
    reread = gp.read_parquet(path, use_threads=False)
    assert reread.crs.to_epsg() == 3153 and reread.equals(frame)
    result.update(
        points_bytes=path.stat().st_size,
        point_export_s=clock() - t,
        elapsed_s=clock() - total,
    )
    print(result, flush=True)
    Path("summary.json").write_text(json.dumps(result, indent=2))
    compare(root)


if __name__ == "__main__":
    export(Path(sys.argv[1]).resolve())
