"""Screen co-located low-slope ground by LAS source ID, without inferring swath boundaries."""

import argparse
import itertools
import json
from pathlib import Path

import laspy
import numpy as np
import rasterio

from faib_sources import sha
from process import ANALYSIS_FIELDS, SOURCE_SHA


def screen(source, dtm):
    if sha(source) != SOURCE_SHA:
        raise ValueError("Expected pinned 093G086444")
    with rasterio.open(dtm) as ds:
        if ds.crs.to_epsg() != 3157 or ds.res != (1, 1):
            raise ValueError("Expected the native metre grid")
        dem = ds.read(1, masked=True).filled(np.nan)
        transform = ds.transform
    down, east = np.gradient(dem)
    gentle = np.hypot(down, east) <= np.tan(np.radians(5))
    by_id = {}
    with laspy.open(
        source, decompression_selection=ANALYSIS_FIELDS.decompress_point_source_id()
    ) as reader:
        for p in reader.chunk_iterator(2_000_000):
            keep = (np.asarray(p.classification) == 2) & ~np.asarray(p.withheld, bool)
            x = np.asarray(p.x)[keep] - transform.c
            y = transform.f - np.asarray(p.y)[keep]
            z = np.asarray(p.z)[keep]
            ids = p.point_source_id[keep]
            r, c = np.floor(y).astype(int), np.floor(x).astype(int)
            inside = (r >= 0) & (c >= 0) & (r < dem.shape[0]) & (c < dem.shape[1])
            r, c = r[inside], c[inside]
            aligned = (
                z[inside]
                - east[r, c] * (x[inside] - c - 0.5)
                - down[r, c] * (y[inside] - r - 0.5)
            )
            good = gentle[r, c] & np.isfinite(aligned) & np.isfinite(dem[r, c])
            cells = (r * dem.shape[1] + c)[good]
            groups = ids[inside][good]
            for k in np.unique(groups):
                if k not in by_id:
                    by_id[k] = np.zeros(dem.size), np.zeros(dem.size, dtype="i4")
                sums, counts = by_id[k]
                mask = groups == k
                np.add.at(sums, cells[mask], aligned[good][mask])
                np.add.at(counts, cells[mask], 1)
    means = {
        k: np.divide(s, n, out=np.full_like(s, np.nan), where=n >= 2)
        for k, (s, n) in by_id.items()
    }
    rows = []
    for a, b in itertools.combinations(sorted(means), 2):
        dz = means[a] - means[b]
        dz = dz[np.isfinite(dz)]
        if len(dz):
            rows.append(
                dict(
                    a=int(a),
                    b=int(b),
                    cells=len(dz),
                    mean_m=round(float(dz.mean()), 5),
                    rmse_m=round(float(np.mean(dz**2) ** 0.5), 5),
                    p95_abs_m=round(float(np.percentile(abs(dz), 95)), 5),
                )
            )
    return dict(
        source=SOURCE_SHA,
        ground_class=2,
        max_slope_deg=5,
        min_observations_per_id=2,
        source_ids=sorted(map(int, means)),
        pairs=rows,
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ["source", "dtm", "output"]:
        p.add_argument("--" + arg, type=Path, required=True)
    args = p.parse_args()
    args.output.write_text(json.dumps(screen(args.source, args.dtm), indent=2) + "\n")
