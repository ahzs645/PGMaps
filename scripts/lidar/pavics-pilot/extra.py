"""Independent 1 m BCTS screening benchmarks. NumPy/SciPy, no package ports.
Method references: r-lidar.github.io/lidRbook/itd.html (local maxima),
cran.r-project.org/web/packages/ForestGapR/ForestGapR.pdf (height and area),
gdal.org/en/stable/programs/gdal_raster_tri.html (Riley terrain ruggedness).
Timings include counts, exclude input decoding and output file writes.
"""

from time import perf_counter
import numpy as np
from scipy import ndimage as ndi


def extras(bem, chm):
    if bem.ndim != 2 or bem.shape != chm.shape or min(bem.shape) < 5:
        raise ValueError("Expected aligned 1 m raster bands, at least 5x5")
    out = {}
    t = perf_counter()
    ok = np.isfinite(chm)
    king = np.ones((3, 3), bool)
    # 8-connected patches below 10 m. Reject open boundaries and unknowns.
    regions, count = ndi.label(ok & (chm < 10), structure=king)
    sizes = np.bincount(regions.ravel(), minlength=count + 1)
    accepted = (sizes >= 25) & (sizes <= 10000)
    accepted[0] = False
    edge = ~ndi.binary_erosion(ok, structure=king, border_value=0)
    accepted[regions[edge]] = False
    out.update(
        chm_valid=int(ok.sum()),
        canopy_ge10=int((ok & (chm >= 10)).sum()),
        gap_count=int(accepted.sum()),
        gap_m2=int(sizes[accepted].sum()),
    )
    del regions, sizes, accepted, edge
    out["gap_s"] = perf_counter() - t

    t = perf_counter()
    row, col = np.ogrid[-2:3, -2:3]
    disk = row**2 + col**2 <= 2.5**2
    supported = ndi.binary_erosion(ok, structure=disk, border_value=0)
    top = ndi.maximum_filter(np.where(ok, chm, -np.inf), footprint=disk)
    candidates = supported & (chm >= 5) & (chm == top)
    # Collapse contiguous flat maxima to one location per plateau.
    regions, n = ndi.label(candidates, structure=king)
    out.update(peak_count=int(n), peak_screen_m2=int(supported.sum()))
    del supported, top, candidates, regions, ok
    out["peak_s"] = perf_counter() - t

    t = perf_counter()
    h, w = bem.shape
    centre = bem[1:-1, 1:-1]
    tri = np.zeros(centre.shape, dtype="float32")
    for y, x in ((0, 0), (0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1), (2, 2)):
        delta = bem[y : y + h - 2, x : x + w - 2] - centre
        tri += np.square(delta, out=delta)
    np.sqrt(tri, out=tri)
    good = np.isfinite(tri)
    # The mean across files is sum(tri_sum_m) / sum(tri_valid).
    out.update(
        tri_valid=int(good.sum()), tri_sum_m=float(tri[good].sum(dtype="float64"))
    )
    out["tri_s"] = perf_counter() - t
    return out
