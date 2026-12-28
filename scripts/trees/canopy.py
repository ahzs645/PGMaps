"""Reads a LiDAR point cloud into 1 m grids for scripts/trees/build.ts.

    python3 scripts/trees/canopy.py cloud.laz bare.bin west north width height out.bin

Writes three grids one after another, north row first: the highest return in each cell and the mean ground return
(metres, 32-bit floats, NaN for none), the share of returns from pulses with more than one, and the share of returns
over 2 m above `bare.bin`, the bare ground on the same grid. Leaves let part of a pulse through and roofs do not; a wire
catches a few returns and lets the rest by. Needs laspy with lazrs, and NumPy.
"""

import sys

import laspy
import numpy as np

NOISE = (7, 18)


def main():
    source, bare, west, north, width, height, out = sys.argv[1:]
    west, north, width, height = float(west), float(north), int(width), int(height)
    size = width * height
    below = np.fromfile(bare, "<f4")
    top = np.full(size, -np.inf)
    ground, grounds, several, high, returns = (np.zeros(size) for _ in range(5))
    with laspy.open(source) as reader:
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
        grids = [top, ground / grounds, several / returns, high / returns]
    with open(out, "wb") as file:
        for grid in grids:
            file.write(grid.astype("<f4").tobytes())


main()
