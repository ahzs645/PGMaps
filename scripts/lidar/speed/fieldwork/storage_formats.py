"""How small the bare earth and canopy height can be stored, how fast, and what each way loses.

    python3 -I storage_formats.py <tiles dir> <out.json>

Reads every `*_bem_chm.tif` in the folder (band 1 bare earth, band 2 canopy height, float32, NaN
where empty) and writes each band again in each way below, as a tiled GeoTIFF with 512 px blocks
and average overviews like the mosaics' COGs, then reads it back. For each way it reports the bytes
over all tiles (and against today's), the seconds to write (overviews included) and to read, the
largest difference from the original on any cell, and whether the empty cells stayed empty. The
products are on a centimetre lattice, so a way that keeps every value within half a centimetre
loses nothing. A codec this GDAL was built without is reported as unavailable, not skipped silently.

Every codec here is open source: PackBits, LZW, DEFLATE (zlib), ZSTD, LZMA (xz), LERC (Esri's,
Apache 2.0) and JPEG-XL (libjxl, BSD). Two ways of holding the numbers:

- `f32-*`: float32 metres, as today. The floating-point predictor (3) helps DEFLATE, LZW, ZSTD and
  LZMA. LERC with `max_z_error` 0 is lossless; with 0.005 it may round within half a centimetre.
- `cm-*`: whole centimetres (Int32 for the bare earth, UInt16 for the canopy height) with a 0.01
  scale in the file and the integer predictor (2). Smaller, but a reader that ignores the scale
  shows centimetres. JPEG-XL takes the UInt16 canopy height only.
"""

import json
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import rasterio

COMMON = {"driver": "GTiff", "tiled": True, "blockxsize": 512, "blockysize": 512, "BIGTIFF": "IF_SAFER"}
WAYS = {
    "f32-none": {},
    "f32-packbits": {"compress": "PACKBITS"},
    "f32-lzw": {"compress": "LZW"},
    "f32-lzw-p3": {"compress": "LZW", "predictor": 3},
    "f32-deflate": {"compress": "DEFLATE"},
    "f32-deflate-p3": {"compress": "DEFLATE", "predictor": 3},  # today's mosaics
    "f32-deflate-p3-l9": {"compress": "DEFLATE", "predictor": 3, "zlevel": 9},
    "f32-zstd-p3-l1": {"compress": "ZSTD", "predictor": 3, "zstd_level": 1},
    "f32-zstd-p3-l9": {"compress": "ZSTD", "predictor": 3, "zstd_level": 9},
    "f32-zstd-p3-l19": {"compress": "ZSTD", "predictor": 3, "zstd_level": 19},
    "f32-lzma-p3": {"compress": "LZMA", "predictor": 3},
    "f32-lerc-lossless": {"compress": "LERC", "max_z_error": 0},
    "f32-lerc-5mm": {"compress": "LERC", "max_z_error": 0.005},
    "f32-lerc-deflate-5mm": {"compress": "LERC_DEFLATE", "max_z_error": 0.005},
    "f32-lerc-zstd-5mm": {"compress": "LERC_ZSTD", "max_z_error": 0.005},
    "f32-jxl-lossless": {"compress": "JXL", "jxl_lossless": "YES"},
    "cm-lzw-p2": {"compress": "LZW", "predictor": 2},
    "cm-deflate-p2": {"compress": "DEFLATE", "predictor": 2},
    "cm-zstd-p2-l9": {"compress": "ZSTD", "predictor": 2, "zstd_level": 9},
    "cm-lzma-p2": {"compress": "LZMA", "predictor": 2},
    "cm-lerc-lossless": {"compress": "LERC", "max_z_error": 0},
    "cm-lerc-zstd-lossless": {"compress": "LERC_ZSTD", "max_z_error": 0},
    "cm-jxl-lossless": {"compress": "JXL", "jxl_lossless": "YES"},
}
BASE = "f32-deflate-p3"
BANDS = {1: "bem", 2: "chm"}
INT_CM = {"bem": ("int32", -2147483648), "chm": ("uint16", 65535)}


def applies(way, band):
    return not (way == "cm-jxl-lossless" and band == "bem")  # JPEG-XL holds no Int32


def write(path, arr, profile, way, band):
    p = {**profile, **COMMON, "count": 1, **WAYS[way]}
    if way.startswith("cm-"):
        dtype, nodata = INT_CM[band]
        data = np.where(np.isfinite(arr), np.rint(arr * 100), nodata).astype(dtype)
        p.update(dtype=dtype, nodata=nodata)
    else:
        data = arr
        p.update(dtype="float32", nodata=np.nan)
    with rasterio.open(path, "w", **p) as d:
        d.write(data, 1)
        if way.startswith("cm-"):
            d.scales, d.offsets = (0.01,), (0.0,)
        d.build_overviews([2, 4, 8, 16, 32], rasterio.enums.Resampling.average)


def read(path, way):
    with rasterio.open(path) as d:
        v = d.read(1)
        if way.startswith("cm-"):
            empty = v == d.nodata
            v = v.astype(np.float64) * d.scales[0]
            v[empty] = np.nan
        return v


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    tifs = sorted(src.glob("*_bem_chm.tif"))
    res = {f"{b}/{w}": {"bytes": 0, "write_s": 0.0, "read_s": 0.0, "max_abs_m": 0.0, "empty_kept": True, "error": None}
           for b in BANDS.values() for w in WAYS if applies(w, b)}
    with tempfile.TemporaryDirectory() as tmp:
        for t in tifs:
            with rasterio.open(t) as d:
                prof = {k: d.profile[k] for k in ("width", "height", "crs", "transform")}
                bands = {BANDS[i]: d.read(i) for i in BANDS}
            for band, arr in bands.items():
                for way in WAYS:
                    r = res.get(f"{band}/{way}")
                    if r is None or r["error"]:
                        continue
                    p = Path(tmp) / f"{band}-{way}.tif"
                    try:
                        t0 = time.perf_counter()
                        write(p, arr, prof, way, band)
                        t1 = time.perf_counter()
                        back = read(p, way)
                        t2 = time.perf_counter()
                    except Exception as e:  # a codec this GDAL lacks
                        r["error"] = f"{type(e).__name__}: {e}"[:200]
                        p.unlink(missing_ok=True)
                        continue
                    r["bytes"] += p.stat().st_size
                    r["write_s"] += t1 - t0
                    r["read_s"] += t2 - t1
                    both = np.isfinite(arr) & np.isfinite(back)
                    if both.any():
                        r["max_abs_m"] = max(r["max_abs_m"], float(np.abs(back[both].astype(np.float64) - arr[both]).max()))
                    r["empty_kept"] &= bool((np.isnan(arr) == np.isnan(back)).all())
                    p.unlink()
            print("tile", t.name, flush=True)
    for band in BANDS.values():
        base = res[f"{band}/{BASE}"]["bytes"]
        for way in WAYS:
            r = res.get(f"{band}/{way}")
            if r is None:
                continue
            r["share_of_today"] = round(r["bytes"] / base, 3) if base and not r["error"] else None
            r["max_abs_m"] = round(r["max_abs_m"], 6)
            r["write_s"], r["read_s"] = round(r["write_s"], 1), round(r["read_s"], 1)
    summary = {"tiles": len(tifs), "gdal": rasterio.__gdal_version__, "today": BASE, "ways": res}
    out.write_text(json.dumps(summary, indent=1))
    for k, r in res.items():
        if r["error"]:
            print(f"{k:30s} unavailable: {r['error']}")
        else:
            print(f"{k:30s} {r['bytes'] / 1e6:9.1f} MB  {r['share_of_today']:6.3f}  write {r['write_s']:6.1f} s  read {r['read_s']:5.1f} s"
                  f"  max {r['max_abs_m']:.4f} m  empty kept {r['empty_kept']}")


if __name__ == "__main__":
    main()
