"""Pair public BC permanent plots and 1 m FAIB products before reading tree measurements."""

from pathlib import Path
import math
import zipfile
import hashlib
import os
import time
import concurrent.futures as cf
import requests
import shapefile
import shapely.geometry as sg
import numpy as np
import pandas as pd
import rasterio
from scipy.spatial import cKDTree
from rasterio.windows import Window
from pyproj import Transformer

base = Path(os.environ.get("BC_PSP", "./field"))
index = Path(os.environ.get("BC_INDEX", "./index.zip"))


def csv_in(s):
    return pd.read_csv(base / f"faib_{s}.csv", low_memory=False)


def match():
    h = csv_in("header")
    ph = csv_in("plot_header")
    v = csv_in("sample_byvisit")
    v = (
        v[(v.MEAS_YR >= 2015) & (v.NO_PLOTS == 1)]
        .merge(h[h.UTM_SOURCE.isin(["PPP", "DGPS"])], on="SITE_IDENTIFIER")
        .merge(ph, on=["SITE_IDENTIFIER", "VISIT_NUMBER", "CLSTR_ID"])
    )
    v = v[(v.PLOT_SHAPE_CODE == "CI") & (v.F_RAD > 0) & (v.F_RAD <= 25)].reset_index(drop=True)
    v["X"], v["Y"] = Transformer.from_crs(4326, 3153, always_xy=True).transform(
        v.Longitude.values, v.Latitude.values
    )
    v = v[np.isfinite(v.X) & np.isfinite(v.Y)].reset_index(drop=True)
    pts = cKDTree(v[["X", "Y"]].values)
    hits = []
    with shapefile.Reader(str(index)) as shp:
        for i, o in enumerate(shp.iterShapes()):
            a, b, c, d = o.bbox
            ix = pts.query_ball_point(
                [(a + c) / 2, (b + d) / 2], math.hypot(c - a, d - b) / 2 + 0.05
            )
            if not ix:
                continue
            r = shp.record(i).as_dict()
            if (
                not r["objstore"].startswith("https://nrs.objectstore.gov.bc.ca/sihgte/")
                or r["status"] != "faib_complete"
            ):
                continue
            if not str(r["startdate"])[:4].isdigit():
                continue
            yr = int(str(r["startdate"])[:4])
            end = int(str(r["enddate"])[:4])
            poly = sg.shape(o.__geo_interface__)
            for j in ix:
                p = v.iloc[j]
                gap = max(abs(p.MEAS_YR - yr), abs(p.MEAS_YR - end))
                if gap > 1 or not poly.covers(sg.Point(p.X, p.Y)):
                    continue
                hits.append(
                    [
                        p.SITE_IDENTIFIER,
                        p.VISIT_NUMBER,
                        p.PLOT,
                        p.X,
                        p.Y,
                        p.F_RAD,
                        p.BEC_ZONE,
                        p.MEAS_YR,
                        yr,
                        gap,
                        r["objstore"],
                        p.PLOT_AREA_MAIN,
                        p.SUBPLOT_RADIUS,
                        p.DBH_LIMIT_TAG,
                        p.TSA,
                    ]
                )
    t = (
        pd.DataFrame(
            hits,
            columns="site visit plot x y rad bec fieldYear flightYear gap url ha subradius tag tsa".split(),
        )
        .sort_values(["gap", "fieldYear", "site"], ascending=[True, False, True])
        .drop_duplicates("site")
    )
    print(
        "visits",
        len(v),
        "matched",
        len(t),
        "tiles",
        t.url.nunique(),
        t.bec.value_counts().to_dict(),
        flush=True,
    )
    t.to_csv("pairs.csv", index=False)


def field():
    v = pd.read_csv("pairs.csv")
    cols = "SITE_IDENTIFIER VISIT_NUMBER PLOT TREE_NO SPECIES DBH HEIGHT LV_D S_F CR_CL AZIMUTH DISTANCE HEIGHT_SOURCE VOL_WSV VOL_MER VOL_DWB TREE_WT BROKEN_TOP_IND".split()
    pieces = []
    for t in pd.read_csv(
        base / "faib_tree_detail.csv", usecols=cols, chunksize=250000, low_memory=False
    ):
        m = t[t.SITE_IDENTIFIER.isin(v.site)].rename(
            columns={"SITE_IDENTIFIER": "site", "VISIT_NUMBER": "visit", "PLOT": "plot"}
        )
        pieces.append(m.merge(v[["site", "visit", "plot"]], on=["site", "visit", "plot"]))
    a = pd.concat(pieces)
    print(a.shape, a.HEIGHT_SOURCE.value_counts().to_dict(), flush=True)
    a.to_csv("field.csv", index=False)


def get(g):
    u, v = g
    key = hashlib.sha256(u.encode()).hexdigest()[:12]
    path = Path("tmp") / (key + ".zip")
    if all(Path(f"crops/{i}.npz").exists() for i in v.site):
        return
    for attempt in range(3):
        try:
            if not path.exists():
                with requests.get(u, timeout=70, stream=True) as r:
                    r.raise_for_status()
                    with path.open("wb") as dst:
                        for block in r.iter_content(1024 * 1024):
                            dst.write(block)
            with zipfile.ZipFile(path) as z:
                tif = next(n for n in z.namelist() if "bem_chm" in n.lower() and n.endswith(".tif"))
                with rasterio.io.MemoryFile(z.read(tif)) as m, m.open() as f:
                    assert f.crs.to_epsg() == 3153 and f.res == (1.0, 1.0) and f.count >= 2, (
                        f.crs,
                        f.res,
                        f.count,
                    )
                    for p in v.itertuples():
                        row, col = f.index(p.x, p.y)
                        win = Window(col - 40, row - 40, 81, 81)
                        data = (
                            f.read(2, window=win, masked=True, boundless=True)
                            .astype("f")
                            .filled(np.nan)
                        )
                        data[(data < 0) | (data > 80)] = np.nan
                        left, top = f.xy(row - 40, col - 40)
                        np.savez_compressed(
                            f"crops/{p.site}.npz", chm=data, x=left - p.x, y=top - p.y
                        )
            print("ok", key, list(v.site), flush=True)
            path.unlink()
            return
        except Exception as e:
            path.unlink(missing_ok=True)
            if attempt == 2:
                print("skip", key, str(e)[:120], flush=True)
            time.sleep(1 + attempt)


if __name__ == "__main__":
    Path("crops").mkdir(exist_ok=True)
    Path("tmp").mkdir(exist_ok=True)
    if not Path("pairs.csv").exists():
        match()
    t = pd.read_csv("pairs.csv")
    with cf.ThreadPoolExecutor(5) as pool:
        calls = [pool.submit(get, g) for g in t.groupby("url", sort=False)]
        if not Path("field.csv").exists():
            field()
        for x in calls:
            x.result()
