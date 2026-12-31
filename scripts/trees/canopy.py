"""Reads a LiDAR point cloud into 1 m grids for scripts/trees/gather.ts.

    python3 scripts/trees/canopy.py cloud.laz bare.bin west north width height out.bin

`bare.bin` is the bare ground on the same grid (metres, 32-bit floats, NaN for none). Writes four grids one after
another, north row first: the highest return above the bare ground (cm, 16 bits), the mean ground return against it (mm,
16 bits), the share of returns from pulses with more than one, and the share over 2 m above it (both in half percents,
8 bits). -32768 and 255 are none. Leaves let part of a pulse through and roofs do not; a wire catches a few returns and
lets the rest by. Needs laspy with lazrs, and NumPy.
"""

import sys

import laspy
import numpy as np
from laspy import DecompressionSelection as Part

NOISE = (7, 18)
PARTS = Part.XY_RETURNS_CHANNEL | Part.Z | Part.CLASSIFICATION | Part.FLAGS


def pack(grid, scale, kind, none, limit):
    whole = np.full(grid.shape, none, kind)
    there = np.isfinite(grid)
    whole[there] = np.clip(np.round(grid[there] * scale), -limit, limit)
    return whole.tobytes()


def main():
    source, bare, west, north, width, height, out = sys.argv[1:]
    west, north, width, height = float(west), float(north), int(width), int(height)
    size = width * height
    below = np.fromfile(bare, "<f4")
    top = np.full(size, -np.inf)
    ground, grounds, several, high, returns = (np.zeros(size) for _ in range(5))
    # The builder reads several clouds at once, so each takes one processor.
    with laspy.open(source, laz_backend=laspy.LazBackend.Lazrs, decompression_selection=PARTS) as reader:
        for points in reader.chunk_iterator(4_000_000):
            kind = np.asarray(points.classification)
            column = np.floor(np.asarray(points.x) - west).astype(np.int64)
            row = np.floor(north - np.asarray(points.y)).astype(np.int64)
            keep = (
                ~np.isin(kind, NOISE)
                & (np.asarray(points.withheld) == 0)
                & (column >= 0)
                & (column < width)
                & (row >= 0)
                & (row < height)
            )
            cell = (row * width + column)[keep]
            z = np.asarray(points.z)[keep]
            np.maximum.at(top, cell, z)
            floor = kind[keep] == 2
            ground += np.bincount(cell[floor], z[floor], size)
            grounds += np.bincount(cell[floor], minlength=size)
            high += np.bincount(cell[z > below[cell] + 2], minlength=size)
            several += np.bincount(cell[np.asarray(points.number_of_returns)[keep] > 1], minlength=size)
            returns += np.bincount(cell, minlength=size)
    top[returns == 0] = np.nan
    with np.errstate(invalid="ignore", divide="ignore"):
        shares = several / returns, high / returns
        above = ground / grounds - below
    with open(out, "wb") as file:
        file.write(pack(top - below, 100, "<i2", -32768, 32767))
        file.write(pack(above, 1000, "<i2", -32768, 32767))
        for share in shares:
            file.write(pack(share, 200, "u1", 255, 200))


main()
