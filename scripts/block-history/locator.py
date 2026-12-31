"""Append a short evidence lookup index to each location run.

The low 21 bits hold seven consecutive three-bit VRI event types. Three
parcel bits, two two-bit severity ratings and six annual fire flags follow.
Deduplicate combinations on the grid to keep the browser map small.
"""

from contextlib import ExitStack
import gzip
import json
from pathlib import Path

import numpy as np
import rasterio

from grid import W, H, TRANSFORM
from sources import SOURCES, PARCELS, FIRES
from disturbance import SEVERITY


def layers():
    for parcel in PARCELS:
        yield f"p{parcel['observed'][:4]}.tif", parcel["shift"], 1
    for fire in SEVERITY:
        yield f"severity{fire['year']-2000}.tif", 24 + 2 * (fire["year"] - 2023), 3
    for fire in FIRES:
        yield f"nbac{fire['year']}.tif", 28 + fire["year"] - 2018, 1


def build():
    locations = np.fromfile("masked-rows.bin", dtype="<u2").reshape(-1, 2)
    offsets = np.r_[0, np.flatnonzero(locations[:, 0] == W) + 1]
    assert len(offsets) == H + 1 and len(locations) == offsets[-1]
    lookup = {0: 0}
    with ExitStack() as files:
        streams = [
            (files.enter_context(gzip.open(f"events{year}.bin.gz")), 3 * (year - 2018))
            for year, _, _ in SOURCES
        ]
        rasters = []
        for name, shift, limit in layers():
            src = files.enter_context(rasterio.open(name))
            if (
                src.shape != (H, W)
                or src.transform != TRANSFORM
                or src.crs.to_epsg() != 3005
            ):
                raise ValueError(f"Unexpected grid for {name}")
            rasters.append((src, shift, limit))
        out = files.enter_context(open("signals.bin", "wb"))
        for start in range(0, H, 100):
            height = min(100, H - start)
            values = np.zeros((height, W), dtype="uint64")
            for stream, shift in streams:
                block = np.frombuffer(stream.read(height * W), dtype="uint8").reshape(
                    height, W
                )
                assert block.max() <= 4
                values |= block.astype("uint64") << shift
            for src, shift, limit in rasters:
                block = src.read(1, window=((start, start + height), (0, W)))
                assert block.max() <= limit
                values |= block.astype("uint64") << shift
            for y, row in enumerate(values, start):
                edges, codes = locations[offsets[y] : offsets[y + 1]].T
                packed = np.repeat(codes, np.diff(edges, prepend=0))
                row[packed == 0] = 0
                ends = np.r_[
                    np.flatnonzero((row[1:] != row[:-1]) | (packed[1:] != packed[:-1])),
                    W - 1,
                ]
                refs = [lookup.setdefault(int(n), len(lookup)) for n in row[ends]]
                assert len(lookup) <= 65536
                out.write(
                    np.column_stack((ends + 1, packed[ends], refs))
                    .astype("<u2")
                    .tobytes()
                )
        assert all(not stream.read(1) for stream, _ in streams)
    Path("signals.json").write_text(json.dumps(list(lookup)))
    print("Distinct combinations", len(lookup))


if __name__ == "__main__":
    build()
