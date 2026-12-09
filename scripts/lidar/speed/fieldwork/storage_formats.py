"""How small the bare earth and canopy height can be stored, and what each way loses.

    python3 -I storage_formats.py <tiles dir> <out.json>

Reads every `*_bem_chm.tif` in the folder (band 1 bare earth, band 2 canopy height, float32, NaN
where empty) and writes each band again in each way below, as a tiled GeoTIFF with 512 px blocks
and overviews like the mosaics' COGs, then reads it back. For each way it reports the bytes over all
tiles (and against today's), the largest difference from the original on any cell, and whether the
empty cells stayed empty. The products are on a centimetre lattice, so a way that keeps every value
within half a centimetre loses nothing.

- `float32-deflate`: what the mosaics use today (DEFLATE, floating-point predictor).
- `float32-zstd`: the same with ZSTD level 9.
- `lerc-deflate`, `lerc-zstd`: LERC with a 5 mm error bound, then DEFLATE or ZSTD. LERC is Esri's
  format; ArcGIS Pro and GDAL both read it.
- `int-cm`: whole centimetres (Int32 for the bare earth, UInt16 for the canopy height) with a 0.01
  scale in the file, DEFLATE with the integer predictor. Smallest when it works, but a reader that
  ignores the scale shows centimetres.
"""

import json
import sys
import tempfile
from pathlib import Path

import numpy as np
import rasterio

COMMON = {"driver": "GTiff", "tiled": True, "blockxsize": 512, "blockysize": 512, "BIGTIFF": "IF_SAFER"}
WAYS = {
    "float32-deflate": {"dtype": "float32", "compress": "DEFLATE", "predictor": 3},
    "float32-zstd": {"dtype": "float32", "compress": "ZSTD", "predictor": 3, "zstd_level": 9},
    "lerc-deflate": {"dtype": "float32", "compress": "LERC_DEFLATE", "max_z_error": 0.005},
    "lerc-zstd": {"dtype": "float32", "compress": "LERC_ZSTD", "max_z_error": 0.005},
    "int-cm": {"compress": "DEFLATE", "predictor": 2},
}
BANDS = {1: "bem", 2: "chm"}
INT_CM = {"bem": ("int32", -2147483648), "chm": ("uint16", 65535)}


def write(path, arr, profile, way, band):
    opts = dict(WAYS[way])
    p = {**profile, **COMMON, "count": 1}
    if way == "int-cm":
        dtype, nodata = INT_CM[band]
        data = np.where(np.isfinite(arr), np.rint(arr * 100), nodata).astype(dtype)
        p.update(dtype=dtype, nodata=nodata, **opts)
    else:
        data = arr
        p.update(nodata=np.nan, **opts)
    with rasterio.open(path, "w", **p) as d:
        d.write(data, 1)
        if way == "int-cm":
            d.scales, d.offsets = (0.01,), (0.0,)
        d.build_overviews([2, 4, 8, 16, 32], rasterio.enums.Resampling.average)


def read(path, way):
    with rasterio.open(path) as d:
        v = d.read(1)
        if way == "int-cm":
            empty = v == d.nodata
            v = v.astype(np.float64) * d.scales[0]
            v[empty] = np.nan
        return v


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    tifs = sorted(src.glob("*_bem_chm.tif"))
    res = {f"{b}/{w}": {"bytes": 0, "max_abs_m": 0.0, "empty_kept": True} for b in BANDS.values() for w in WAYS}
    with tempfile.TemporaryDirectory() as tmp:
        for t in tifs:
            with rasterio.open(t) as d:
                prof = {k: d.profile[k] for k in ("width", "height", "crs", "transform")}
                bands = {BANDS[i]: d.read(i) for i in BANDS}
            for band, arr in bands.items():
                for way in WAYS:
                    p = Path(tmp) / f"{band}-{way}.tif"
                    write(p, arr, prof, way, band)
                    back = read(p, way)
                    r = res[f"{band}/{way}"]
                    r["bytes"] += p.stat().st_size
                    both = np.isfinite(arr) & np.isfinite(back)
                    if both.any():
                        r["max_abs_m"] = max(r["max_abs_m"], float(np.abs(back[both].astype(np.float64) - arr[both]).max()))
                    r["empty_kept"] &= bool((np.isnan(arr) == np.isnan(back)).all())
                    p.unlink()
            print("tile", t.name, flush=True)
    for band in BANDS.values():
        base = res[f"{band}/float32-deflate"]["bytes"]
        for way in WAYS:
            r = res[f"{band}/{way}"]
            r["share_of_today"] = round(r["bytes"] / base, 3)
            r["max_abs_m"] = round(r["max_abs_m"], 6)
    summary = {"tiles": len(tifs), "gdal": rasterio.__gdal_version__, "ways": res}
    out.write_text(json.dumps(summary, indent=1))
    for k, r in res.items():
        print(f"{k:24s} {r['bytes'] / 1e6:9.1f} MB  {r['share_of_today']:6.3f}  max {r['max_abs_m']:.4f} m  empty kept {r['empty_kept']}")


if __name__ == "__main__":
    main()
