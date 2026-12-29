"""Distinguish class/angle exclusions from actual multiple-source coverage."""

import argparse
import json
from pathlib import Path

import laspy
import numpy as np
import rasterio
from scipy.ndimage import distance_transform_edt, label

from audit_faib import sheet_mask, density
from faib_sources import sha
from process import SOURCE_SHA, ANALYSIS_FIELDS


def screen(source, grid, index, output):
    if sha(source) != SOURCE_SHA:
        raise ValueError("Unexpected LAZ")
    with rasterio.open(grid) as ds:
        if (
            ds.crs.to_epsg() != 3157
            or ds.shape != (1396, 1648)
            or ds.transform != rasterio.transform.from_origin(511498, 5972415, 1, 1)
        ):
            raise ValueError("Expected native grid")
        mask, _ = sheet_mask(index, ds)
        transform = ds.transform
        profile = ds.profile
    h, w = mask.shape
    fields = ANALYSIS_FIELDS.decompress_scan_angle().decompress_point_source_id()
    last = np.zeros(mask.size, dtype="u4")
    first = np.zeros_like(last)
    by_id = {}
    quality = dict(class_12=0, class_12_above_29=0, other_above_29=0, overlap_flags=0)
    with laspy.open(source, decompression_selection=fields) as reader:
        for p in reader.chunk_iterator(2_000_000):
            c = np.asarray(p.classification)
            oblique = np.abs(p.scan_angle.astype("i4")) * 0.006 > 29
            quality["class_12"] += int((c == 12).sum())
            quality["class_12_above_29"] += int(((c == 12) & oblique).sum())
            quality["other_above_29"] += int(((c != 12) & oblique).sum())
            flag = np.asarray(p.overlap, dtype=bool)
            quality["overlap_flags"] += int(flag.sum())
            cols = np.clip(
                np.floor(np.asarray(p.x) - transform.c).astype("i4"), 0, w - 1
            )
            rows = np.clip(
                np.floor(transform.f - np.asarray(p.y)).astype("i4"), 0, h - 1
            )
            ids = rows * w + cols
            ok = (c != 7) & (c != 18) & ~np.asarray(p.withheld, dtype=bool)
            screened = ok & (c != 12) & ~flag
            ends = p.return_number == p.number_of_returns
            np.add.at(last, ids[ok & ends], 1)
            np.add.at(first, ids[screened & (p.return_number == 1)], 1)
            for flight in np.unique(p.point_source_id):
                if int(flight) not in by_id:
                    by_id[int(flight)] = np.zeros_like(last)
                np.add.at(
                    by_id[int(flight)],
                    ids[screened & ends & (p.point_source_id == flight)],
                    1,
                )
    counts = np.stack(list(by_id.values())).reshape(-1, h, w)
    clean = counts.sum(0, dtype="u4")
    first = first.reshape(h, w)
    last = last.reshape(h, w)
    sources = (counts > 0).sum(0)
    edge = distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1] <= 20
    components, n = label(mask & (clean == 0))
    sizes = np.bincount(components.ravel())[1:]
    report = dict(
        quality=quality,
        first=density(first, mask, 8),
        last=density(clean, mask, 8),
        last_including_12=density(last, mask, 13.2),
        maximum_per_source=density(counts.max(0), mask, 8),
        multiple_source_percent=float((sources[mask] > 1).mean() * 100),
        below_8_both_percent=float(
            ((clean[mask] < 8) & (first[mask] < 8)).mean() * 100
        ),
        edge=density(clean, mask & edge, 8),
        interior=density(clean, mask & ~edge, 8),
        empty_4_connected_components=n,
        at_least_two_empty_cells=int((sizes >= 2).sum()),
        largest_empty_cells=int(sizes.max(initial=0)),
    )
    report["first"]["mean_first_returns_per_m2"] = report["first"].pop(
        "mean_last_returns_per_m2"
    )
    profile.update(count=4, dtype="int32", nodata=-1, compress="deflate", predictor=2)
    with rasterio.open(output, "w", **profile) as out:
        for i, (values, name) in enumerate(
            [
                (first, "first screened"),
                (clean, "last screened"),
                (last, "last including class 12"),
                (sources, "distinct point source IDs, last screened"),
            ],
            1,
        ):
            out.write(np.where(mask, values.astype("i4"), -1), i)
            out.set_band_description(i, name)
    return report


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ["source", "grid", "index", "output"]:
        p.add_argument("--" + name, required=True, type=Path)
    a = p.parse_args()
    print(json.dumps(screen(a.source, a.grid, a.index, a.output), indent=2))
