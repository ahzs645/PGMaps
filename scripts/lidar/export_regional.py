"""Export the experimental 093G086444 surfaces for lazy display in PGMaps."""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
import rasterio
import shapefile
from pyproj import Transformer

from faib_metrics import NAMES
from process import SOURCE_SHA


def metric(name):
    if name.startswith("chm_b"):
        return f"Returns ≤ {int(name[-2:])}% of maximum height", "fraction"
    if name.startswith("chm_vc"):
        return f"Vertical complexity · {[1,5,10,15][int(name[-1])]} m bins", "index"
    if name in ("cov_gap", "dns_gap"):
        return (
            "First" if name == "cov_gap" else "All"
        ) + " returns below 1.37 m", "fraction"
    group, k = ("Treetops", name[2:]) if name.startswith("TT") else ("Canopy", name[4:])
    if k.startswith("p"):
        return f"{group} · P{int(k[1:])}", "m"
    title, unit = {
        "avg": ("mean height", "m"),
        "min": ("minimum", "m"),
        "max": ("maximum", "m"),
        "qav": ("mean squared height", "m²"),
        "std": ("standard deviation", "m"),
        "kur": ("kurtosis", "index"),
        "ske": ("skewness", "index"),
        "all": ("count", ""),
    }[k]
    return ("Returns" if name == "chm_all" else group) + " · " + title, unit


def check_source(sheet):
    metadata = json.loads(
        (sheet.parent.parent / "stage" / sheet.name / "source.json").read_bytes()
    )
    if metadata["sheet"] != sheet.name or metadata["sha256"] != SOURCE_SHA:
        raise ValueError("Regional source differs from viewer tile")


def build(sheet, output):
    check_source(sheet)
    if sheet.name != "093G086444":
        raise ValueError("Viewer targets 093G086444")
    output.mkdir(exist_ok=True, parents=True)
    ll = Transformer.from_crs(3153, 4326, always_xy=True)
    layers = []
    for path, descriptions in [
        (
            "bem_chm",
            [
                ("bem", "Ground elevation · CGVD2013", "m"),
                ("chm", "Canopy height", "m"),
            ],
        ),
        (
            "cover",
            [
                ("cover2", "Cover >2 m · 21 m window", "%"),
                ("cover5", "Cover >5 m · 21 m window", "%"),
            ],
        ),
        ("csm", [(name, *metric(name)) for name in NAMES]),
    ]:
        with rasterio.open(sheet / (path + ".tif")) as ds:
            if (
                ds.crs.to_epsg() != 3153
                or ds.count != len(descriptions)
                or (path == "csm" and list(ds.descriptions) != NAMES)
            ):
                raise ValueError("Unexpected regional product")
            left, bottom, right, top = ds.bounds
            corners = [
                ll.transform(x, y)
                for x, y in [(left, top), (right, top), (right, bottom), (left, bottom)]
            ]
            for band, (key, title, unit) in enumerate(descriptions, 1):
                v = ds.read(band)
                scale = 100 if path != "csm" else 1
                lo, hi = map(float, (np.nanmin(v), np.nanmax(v)))
                if unit == "fraction":
                    lo, hi = 0, 1
                offset = int(np.floor(lo)) if scale == 100 else 0
                if scale == 100:
                    if (hi - offset) * scale >= 65534:
                        raise ValueError("Out of encoding range")
                    payload = np.where(
                        np.isfinite(v), np.round((v - offset) * scale), 65535
                    ).astype("<u2")
                else:
                    payload = v.astype("<f4")
                filename = key + ".grid"
                (output / filename).write_bytes(
                    gzip.compress(payload.tobytes(), compresslevel=6, mtime=0)
                )
                layers.append(
                    dict(
                        id=key,
                        title=title,
                        unit=unit,
                        min=lo,
                        max=hi,
                        offset=offset,
                        resolution=ds.res[0],
                        width=ds.width,
                        height=ds.height,
                        left=left,
                        top=top,
                        coordinates=corners,
                        file=filename,
                    )
                )
    # One grid-cell centre per treetop. Publish as coordinates for true point symbols at any zoom.
    with shapefile.Reader(str(sheet / "treetops.shp")) as reader:
        points = np.array(
            [(*f.shape.points[0], f.record[0]) for f in reader.iterShapeRecords()]
        )
    lon, lat = ll.transform(points[:, 0], points[:, 1])
    xyh = np.column_stack((lon.round(8), lat.round(8), points[:, 2]))
    (output / "tops.grid").write_bytes(
        gzip.compress(xyh.astype("<f8").tobytes(), mtime=0)
    )
    (output / "catalog.json").write_text(
        json.dumps(
            dict(
                source=SOURCE_SHA, sheet=sheet.name, treetops=len(points), layers=layers
            ),
            separators=(",", ":"),
        )
        + "\n"
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--sheet", type=Path, required=True)
    p.add_argument(
        "--output", type=Path, default=Path("src/pages/dev-lidar/regional/data")
    )
    build(**vars(p.parse_args()))
