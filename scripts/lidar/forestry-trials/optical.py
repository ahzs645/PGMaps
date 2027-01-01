"""Retain only small public Sentinel-2 L2A crops at the study sites."""

import csv
import json
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
import tifffile
from pyproj import Transformer

out = Path("satellite")
regions = ["093N", "094A", "094J"]
plots = list(csv.DictReader(Path("inputs/BC-plots.csv").read_text().splitlines()))


def get(url, a, b):
    for i in range(3):
        try:
            with urlopen(
                Request(url, headers={"Range": f"bytes={a}-{b}"}), timeout=35
            ) as fp:
                assert fp.status == 206 and fp.headers["content-range"].startswith(
                    f"bytes {a}-{b}/"
                )
                data = fp.read(b - a + 2)
                assert len(data) == b - a + 1
                return data
        except Exception:
            if i == 2:
                raise
            time.sleep(2 + i)


def crop(f, band, pts):
    p = out / (f["id"] + "_" + band + ".npz")
    if p.exists():
        return dict(np.load(p))
    a = f["assets"][band]
    url = a["href"]
    res, _, e, _, _, n = a["proj:transform"]
    assert f["properties"]["proj:epsg"] == 32610
    assert f["properties"]["earthsearch:boa_offset_applied"] is True
    d = {}
    with tifffile.TiffFile(BytesIO(get(url, 0, 16383))) as t:
        page = t.pages[0]
        b = page.tilewidth
        assert b == page.tilelength and list(page.shape) == a["proj:shape"]
        spans = {}
        cells = {}
        for name, (x, y, size) in pts.items():
            j = (x - e) / res
            i = (n - y) / res
            width = int(np.ceil((size + 45) / res))
            jj, ii = np.meshgrid(
                np.arange(int(j) - width, int(j) + width + 1),
                np.arange(int(i) - width, int(i) + width + 1),
            )
            assert (
                ii.min() >= 0
                and ii.max() < page.shape[0]
                and jj.min() >= 0
                and jj.max() < page.shape[1]
            )
            ids = ii // b * ((page.shape[1] + b - 1) // b) + jj // b
            for num in np.unique(ids):
                spans.setdefault(int(num), []).append(name)
            cells[name] = (ii, jj, ids)
            d[name] = np.zeros(ids.shape, dtype="u2")
            d[name + "_origin"] = np.array(
                [e + jj.min() * res, n - ii.min() * res, res]
            )
        for k, names in spans.items():
            start = page.dataoffsets[k]
            length = page.databytecounts[k]
            raw = get(url, start, start + length - 1)
            data = page.decode(raw, k)[0].reshape(b, b)
            for name in names:
                ii, jj, ids = cells[name]
                mask = ids == k
                d[name][mask] = data[ii[mask] % b, jj[mask] % b]
    d["source"] = url
    d["scale"] = a["raster:bands"][0].get("scale", 1)
    d["offset_applied"] = True
    np.savez_compressed(p, **d)
    return d


def extract(d, name, x, y):
    ex, ny, step = d[name + "_origin"]
    return d[name][
        np.floor((ny - y) / step).astype(int), np.floor((x - ex) / step).astype(int)
    ]


def footprint(site, pt, dx=0, dy=0):
    x, y, r = pt
    if site.startswith("cell"):
        u = np.arange(-50, 50) + 0.5
        xx, yy = np.meshgrid(u, u)
    else:
        u = np.arange(-np.ceil(r), np.ceil(r)) + 0.5
        xx, yy = np.meshgrid(u, u)
        ok = xx**2 + yy**2 <= r * r
        xx, yy = xx[ok], yy[ok]
    return x + xx.ravel() + dx, y + yy.ravel() + dy


def sites(s):
    trans = Transformer.from_crs(3157, 32610, always_xy=True)
    pts = {
        r["site"]: (
            *trans.transform(float(r["utm10_e"]), float(r["utm10_n"])),
            float(r["radius_m"]),
        )
        for r in plots
        if r["sheet"].startswith(s)
    }
    if s == "093N":
        tr = Transformer.from_crs(3005, 32610, always_xy=True)
        for r in csv.DictReader(
            Path("inputs/Gaffney-hectares.csv").read_text().splitlines()
        ):
            pts["cell" + r["cell"]] = (
                *tr.transform(
                    float(r["easting_sw"]) + 50, float(r["northing_sw"]) + 50
                ),
                55,
            )
    return pts


def select():
    records = []
    for s in regions:
        pts = sites(s)
        items = json.loads(Path(s + ".json").read_text())["features"]
        for month in ("06", "08", "09"):
            options = sorted(
                [f for f in items if f["id"].split("_")[2][4:6] == month],
                key=lambda f: f["properties"]["eo:cloud_cover"],
            )
            for f in options:
                a = crop(f, "scl", pts)
                clean = {
                    k: np.isin(extract(a, k, *footprint(k, v)), [4, 5]).mean()
                    for k, v in pts.items()
                }
                low = min(frac for k, frac in clean.items() if not k.startswith("cell"))
                print(s, month, f["id"], low, min(clean.values()), flush=True)
                if low < 0.9:
                    continue
                records.append(
                    {
                        "region": s,
                        "month": month,
                        "scene": f["id"],
                        "scene_cloud": f["properties"]["eo:cloud_cover"],
                        "min_valid": low,
                    }
                )
                break
            else:
                raise ValueError((s, month))
    with open("satellite/scenes.csv", "w") as g:
        w = csv.DictWriter(g, records[0])
        w.writeheader()
        w.writerows(records)


def download():
    items = {
        f["id"]: f
        for s in regions
        for f in json.loads(Path(s + ".json").read_text())["features"]
    }

    def go(r):
        name, band = r
        d = crop(items[name["scene"]], band, sites(name["region"]))
        print(
            name["scene"],
            band,
            "median DN",
            np.median(next(iter(d.values()))),
            flush=True,
        )

    with ThreadPoolExecutor(3) as ex:
        list(
            ex.map(
                go,
                [
                    (s, b)
                    for s in csv.DictReader(
                        Path("satellite/scenes.csv").read_text().splitlines()
                    )
                    for b in ("red", "nir", "rededge1", "rededge2", "swir16", "green")
                ],
            )
        )


if __name__ == "__main__":
    select()
    download()
