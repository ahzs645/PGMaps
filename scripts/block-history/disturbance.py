"""Compare the original harvest screen with dated stand and severity evidence.

No observations come from the test openings. The original VRI is immutable.
"""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import rasterio

from grid import H, W, TRANSFORM
from summarise import young_bins

# Evidence codes in the locator. Insect damage alone does not reset a stand.
YOUNG_BURN, YOUNG_OTHER, BURN, OTHER = 1, 2, 3, 4
SEVERITY = [
    dict(
        year=2023,
        observed="2024-09-01",
        available="2025-02-21",
        sha256="1b0088a8163c2f05b92e5c07fd832bbcf01ec823cbeed1620683fd4ae61f3edb",
    ),
    dict(
        year=2024,
        observed="2024-09-29",
        available="2025-02-27",
        sha256="3e22c6a66e7d0f1ae59f55e796c356ef9fe75521fba173a0d0fc175866edaf20",
    ),
]


def raster(name):
    with rasterio.open(name) as src:
        if (
            src.shape != (H, W)
            or src.transform != TRANSFORM
            or src.crs.to_epsg() != 3005
        ):
            raise ValueError(f"Unexpected grid for {name}")
        return src.read(1)


def read_events(year):
    with gzip.open(f"events{year}.bin.gz") as stream:
        return np.frombuffer(stream.read(), dtype=np.uint8).reshape(H, W)


def expanded(vri, events, high):
    """Scenario only. Keep old beetle stands. Never double count harvested cells."""
    result = vri.copy()
    # A high-severity pixel needs a treed or forest-edge indication from VRI.
    # An age-supported young VRI event is already an edge in the age calculation.
    severe_forest = high & ((vri & 34) > 0)
    young = (events == YOUNG_BURN) | (events == YOUNG_OTHER)
    result[young | severe_forest] |= 64
    # Only severe cells can change the old/interior estimates in this scenario.
    result[severe_forest] = (result[severe_forest] & (255 - 8 - 16)) | 32
    return result


def high_burn(last):
    high = np.zeros((H, W), dtype=bool)
    for y in range(23, last + 1):
        high |= raster(f"severity{y}.tif") == 3
    return high


def model(year, last):
    vri = np.load(f"vri{year}.npy", mmap_mode="r")
    zones = np.load("zones.npy", mmap_mode="r")
    size = len(json.loads(Path("zones.json").read_text())) + 1
    scenario = expanded(vri, read_events(year), high_burn(last))
    young_bins(scenario, zones, size, f"newclasses{year}-{last}.npy")


if __name__ == "__main__":
    model(*map(int, sys.argv[1:]))
