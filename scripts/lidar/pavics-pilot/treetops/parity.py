"""Compare the native kernels with SciPy, archived masks and the former fused executable."""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import rasterio as rio
from scipy import ndimage as ndi

from native import detect


def oracle(a, minimum, variable):
    finite = np.isfinite(a)
    mask = np.full(a.shape, 2, "u1")
    for radius in ([1, 2, 3] if variable else [2]):
        y, x = np.ogrid[-radius : radius + 1, -radius : radius + 1]
        fp = x * x + y * y <= (radius + 0.5) ** 2
        good = ndi.binary_erosion(finite, structure=fp)
        if variable:
            good &= np.where(a < 10, 1, np.where(a < 20, 2, 3)) == radius
        mask[good] = 0
        high = ndi.maximum_filter(np.where(finite, a, -np.inf), footprint=fp)
        mask[good & (a >= minimum) & (a == high)] = 1
    labels, _ = ndi.label(mask == 1, np.ones((3, 3), bool))
    cells = np.flatnonzero(mask == 1)
    first = np.unique(labels.ravel()[cells], return_index=True)[1]
    mask[mask == 1] = 0
    mask.ravel()[cells[first]] = 1
    return mask


def cases():
    rng = np.random.default_rng(704)
    for i in range(96):
        a = rng.choice(
            np.array([0, 2.9, 3, 5, 7, 9.99, 10, 19.99, 20, 26, 80, np.nan], "f"),
            (5 + i, 5 + i * 7 % 61),
        )
        if i % 3 == 0:
            a[:] = 5
        if i % 5 == 0:
            a.ravel()[::43] = np.inf
        if i % 7 == 0:
            a[:, 2:8] = 20
        for cut in (3.0, 5.0):
            for variable in (False, True):
                assert np.array_equal(
                    detect(a, cut, variable), oracle(a, cut, variable)
                ), (i, cut, variable)
    print("384 detector cases passed")


def compare(root, old, new):
    files = sorted((root / "tiles").glob("*_bem_chm.tif"))
    assert len(files) == 184
    elapsed = [0.0, 0.0]
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "bands"
        for i, f in enumerate(files):
            with rio.open(f) as ds:
                assert ds.descriptions == ("BEM", "CHM") and ds.res == (1, 1)
                a = ds.read().astype("<f4")
            a.tofile(src)
            for k in [i % 2, 1 - i % 2]:
                exe = (old, new)[k]
                elapsed[k] += float(
                    subprocess.check_output(
                        [exe, str(a.shape[-1]), src, Path(d) / str(k)], text=True
                    )
                )
            assert (Path(d) / "0").read_bytes() == (Path(d) / "1").read_bytes(), f.name
            if i % 25 == 0:
                print(i + 1, elapsed)
    result = dict(tiles=len(files), before_s=elapsed[0], after_s=elapsed[1])
    print(result)
    Path("parity.json").write_text(json.dumps(result))


if __name__ == "__main__":
    cases()
    if len(sys.argv) > 1:
        compare(*map(Path, sys.argv[1:]))
