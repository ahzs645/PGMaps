"""Compare GeoTIFF storage, full reads and a one-band 100 m window on real sheets."""

import argparse
import random
import statistics
import time
from pathlib import Path
import zipfile

import numpy as np
import rasterio as rio
from rasterio.io import MemoryFile
from rasterio.windows import Window
from benchmark_compression import check, save


def variants(kind):
    isint = kind == "crowns"
    size = 32 if kind == "metrics" else 256
    tiled = dict(tiled=True, blockxsize=size, blockysize=size)
    predict = 2 if isint else 3
    yield "Plain TIFF", {}
    yield "Current DEFLATE", dict(
        compress="DEFLATE", predictor=1 if isint else 3, zlevel=6
    )
    yield "Tiled LZW", dict(**tiled, compress="LZW", predictor=predict)
    for name, params in [
        ("DEFLATE", dict(compress="DEFLATE", zlevel=6)),
        ("Zstd 3", dict(compress="ZSTD", zstd_level=3)),
        ("Zstd 9", dict(compress="ZSTD", zstd_level=9)),
    ]:
        yield "Tiled " + name, dict(**tiled, **params, predictor=predict)
        if name != "Zstd 9" and not isint:
            yield "Band " + name, dict(
                **tiled, **params, predictor=predict, interleave="band"
            )
    yield "DEFLATE no predictor", dict(**tiled, compress="DEFLATE", zlevel=6)
    yield "Zstd no predictor", dict(**tiled, compress="ZSTD", zstd_level=3)
    yield "DEFLATE 1 no predictor", dict(**tiled, compress="DEFLATE", zlevel=1)
    if not isint:
        yield "Band DEFLATE no predictor", dict(
            **tiled, compress="DEFLATE", zlevel=6, interleave="band"
        )
        yield "Band Zstd no predictor", dict(
            **tiled, compress="ZSTD", zstd_level=3, interleave="band"
        )
    yield "LERC Zstd exact", dict(
        **tiled, compress="LERC_ZSTD", max_z_error=0, zstd_level=3
    )
    if kind == "surfaces":
        yield "LERC Zstd 1 cm", dict(
            **tiled, compress="LERC_ZSTD", max_z_error=0.01, zstd_level=3
        )


def test(path, kind, repeats):
    with rio.open(path) as s:
        profile = {
            k: s.profile[k]
            for k in (
                "driver",
                "count",
                "width",
                "height",
                "nodata",
                "dtype",
                "crs",
                "transform",
            )
        }
        data = s.read()
        tags = s.tags()
        band_tags = [s.tags(i) for i in s.indexes]
        masks = s.read_masks()
        names = s.descriptions
        res = s.res[0]
        size = round(100 / res)
        band = min(2, s.count)
        c = (s.width - size) // 2
        r = (s.height - size) // 2
        win = Window(c, r, size, size)
        original = s.tags(ns="IMAGE_STRUCTURE")
    cases = list(variants(kind))
    output = {name: dict(runs=[]) for name, _ in cases}
    rng = random.Random(20261211)
    valid = np.isfinite(data)
    for run in range(repeats):
        rng.shuffle(cases)
        for name, options in cases:
            record = output[name]
            if "error" in record:
                continue
            with MemoryFile() as f:
                start = time.perf_counter()
                try:
                    with f.open(**profile, **options) as ds:
                        ds.write(data)
                        ds.update_tags(**tags)
                        ds.descriptions = names
                        if not name.endswith("1 cm"):
                            for i, values in enumerate(band_tags, 1):
                                if values:
                                    ds.update_tags(i, **values)
                except rio.errors.RasterioError as ex:
                    record["error"] = str(ex)
                    continue
                written = time.perf_counter()
                with f.open() as ds:
                    restored = ds.read()
                    full = time.perf_counter()
                    check(
                        ds.crs == profile["crs"]
                        and ds.transform == profile["transform"]
                        and ds.descriptions == names
                        and ds.dtypes[0] == profile["dtype"],
                        name + " metadata",
                    )
                    check(
                        all(ds.tags().get(k) == v for k, v in tags.items()),
                        name + " tags",
                    )
                    check(
                        np.array_equal(ds.nodata, profile["nodata"], equal_nan=True),
                        name + " nodata",
                    )
                    check(
                        np.array_equal(masks, ds.read_masks()), name + " missing mask"
                    )
                    if not name.endswith("1 cm"):
                        for i, values in enumerate(band_tags, 1):
                            check(
                                all(ds.tags(i).get(k) == v for k, v in values.items()),
                                name + " band metadata",
                            )
                    record["layout"] = ds.tags(ns="IMAGE_STRUCTURE")
                    record["blocks"] = list(ds.block_shapes[0])
                    if "compress" in options:
                        check(
                            record["layout"].get("COMPRESSION") == options["compress"],
                            name + " codec",
                        )
                t = time.perf_counter()
                with f.open() as ds:
                    small = ds.read(band, window=win)
                cut = time.perf_counter()
                check(
                    np.array_equal(
                        small,
                        restored[band - 1, r : r + size, c : c + size],
                        equal_nan=True,
                    ),
                    name + " window",
                )
                check(
                    np.array_equal(valid, np.isfinite(restored)), name + " missing mask"
                )
                same = np.array_equal(data, restored, equal_nan=True)
                if name.endswith("1 cm"):
                    max_error = float(np.max(np.abs(restored[valid] - data[valid])))
                    check(max_error <= 0.0101, name + " error bound")
                    record.update(
                        max_m=max_error,
                        changed=int(np.count_nonzero(restored[valid] != data[valid])),
                        threshold_changes={
                            str(h): int(
                                np.count_nonzero((restored[1] >= h) != (data[1] >= h))
                            )
                            for h in (2, 4, 5)
                        },
                    )
                else:
                    check(same, name + " cell values")
                record["exact"] = same
                record["runs"].append(
                    dict(
                        bytes=len(f),
                        write_ms=(written - start) * 1000,
                        read_ms=(full - written) * 1000,
                        window_ms=(cut - t) * 1000,
                    )
                )
    for record in output.values():
        if "error" not in record:
            record.update(
                {
                    k: statistics.median(t[k] for t in record["runs"])
                    for k in record["runs"][0]
                }
            )
    return dict(
        name=Path(path).name,
        kind=kind,
        shape=list(data.shape),
        raw_bytes=data.nbytes,
        original=original,
        stats=output,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sheet",
        action="append",
        type=Path,
        required=True,
        help="Directory containing the three PGMaps GeoTIFFs",
    )
    parser.add_argument("--faib", type=Path, help="FAIB product ZIP")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args()
    sources = []
    for kind, f in [
        ("surfaces", "bem_chm.tif"),
        ("metrics", "csm.tif"),
        ("crowns", "faib-watershed.tif"),
    ]:
        for p in args.sheet:
            sources.append((kind, p / f, p.name))
        if kind != "crowns" and args.faib:
            with zipfile.ZipFile(args.faib) as z:
                (item,) = [
                    k
                    for k in z.namelist()
                    if "_" + f[:-4] + "_" in k and k.endswith(".tif")
                ]
            sources.append(
                (kind, "zip://" + str(args.faib.resolve()) + "!" + item, args.faib.stem)
            )
    records = []
    with rio.Env(GDAL_NUM_THREADS="1"):
        for kind, path, sheet in sources:
            d = test(path, kind, args.repeats)
            d["sheet"] = sheet
            print(
                sheet,
                kind,
                [(k, v.get("bytes", v.get("error"))) for k, v in d["stats"].items()],
                flush=True,
            )
            records.append(d)
            save(args.output, "rasters", records)
