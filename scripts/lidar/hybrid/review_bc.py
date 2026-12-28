"""Make a self-contained, offline field review from an expedition run."""

import argparse
import base64
import io
import json
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.transform import from_bounds


def encode(data):
    b = io.BytesIO()
    Image.fromarray(data).save(b, "JPEG", quality=91, subsampling=0)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


def renders(file, field):
    if file.exists():
        with rasterio.open(file) as src:
            aff = src.transform
            units = src.crs
            width = src.width
            d = src.read(out_shape=(7, 960, 960), resampling=Resampling.nearest).astype(
                "float32"
            )
            valid = d[6] == 65535
            if not valid.any():
                raise ValueError("No valid pixels in field window")
            out = {}
            for name, inds in [("RGB", [2, 1, 0]), ("NIR", [4, 2, 1])]:
                a = d[inds].transpose(1, 2, 0)
                lo, hi = np.percentile(a[valid], [1, 99], axis=0)
                vis = np.clip((a - lo) / np.maximum(1, hi - lo), 0, 1) ** 0.72
                vis[~valid] = 0.12
                out[name] = encode((vis * 255).astype("uint8"))
            for name, arr in [
                ("NDVI", (d[4] - d[2]) / np.maximum(1, d[4] + d[2])),
                ("LWIR", d[5]),
            ]:
                if name == "LWIR":
                    lo, hi = np.percentile(arr[valid], [2, 98])
                    lut = [
                        [35, 46, 87],
                        [108, 73, 140],
                        [193, 67, 78],
                        [241, 152, 75],
                        [255, 247, 198],
                    ]
                else:
                    lo, hi = 0, 1
                    lut = [
                        [89, 54, 51],
                        [206, 153, 95],
                        [238, 224, 145],
                        [120, 177, 97],
                        [0, 81, 63],
                    ]
                channels = [
                    np.interp(arr, np.linspace(lo, hi, len(lut)), channel)
                    for channel in zip(*lut)
                ]
                vis = np.stack(channels, axis=2)
                vis[~valid] = 28
                out[name] = encode(vis.astype("uint8"))
    else:
        units = 32608
        x, y = Transformer.from_crs(4326, units, always_xy=True).transform(
            field.lon.to_numpy(), field.lat.to_numpy()
        )
        cx, cy = np.median(x), np.median(y)
        aff = from_bounds(cx - 27, cy - 27, cx + 27, cy + 27, 960, 960)
        width = 960
        out = {}

    def pos(epsg, x, y):
        xx, yy = Transformer.from_crs(epsg, units, always_xy=True).transform(x, y)
        return [
            round((xx - aff.c) / aff.a / width, 6),
            round((yy - aff.f) / aff.e / width, 6),
        ]

    return out, round(width * aff.a, 2), pos


def build(root, results, output):
    crowns = pd.read_csv(results / "crown_pixels.csv")
    field = pd.read_csv(results / "field.csv")
    links = pd.read_csv(results / "tentative.csv")
    stats = pd.read_csv(results / "association.csv")
    predictions = {}
    path = results / "nested_predictions.csv"
    if path.exists() and (results / "nested_scores.csv").exists():
        actual = field.set_index("stem")["species"].to_dict()
        for row in pd.read_csv(path).itertuples():
            if actual.get(row.stem) != row.species:
                raise ValueError("Nested predictions do not match the field survey")
            predictions.setdefault(row.stem, []).append(
                {
                    "family": row.family,
                    "radius": row.radius,
                    "predicted": row.predicted,
                    "seen": row.seen,
                }
            )
    sites = []
    for site, g in field.groupby("site"):
        layers, metres, point = renders(root / "chips" / f"{site}_field.tif", g)
        trees = [
            {
                "id": t.stem,
                "species": t.species,
                "predictions": predictions.get(t.stem, []),
                "h": t.height,
                "d": None if pd.isna(t.dbh) else t.dbh,
                "xy": point(4326, t.lon, t.lat),
            }
            for t in g.itertuples()
        ]
        a = crowns[crowns["plot"] == site + "_00"]
        detected = [
            {
                "id": int(t.crown),
                "h": round(t.lidar_h, 2),
                "xy": point(int(t.epsg), t.x, t.y),
                "apex": point(int(t.epsg), t.apex_x, t.apex_y),
            }
            for t in a.itertuples()
        ]
        sites.append(
            {
                "key": site,
                "date": g.date.iloc[0],
                "metres": metres,
                "layers": layers,
                "trees": trees,
                "crowns": detected,
                "links": links[links.site == site].round(4).to_dict("records"),
                "stats": stats[stats.site == site].round(2).to_dict("records"),
            }
        )
    data = {"sites": sites}
    for label, path in [
        ("drone", "drone_scores"),
        ("nested", "nested_scores"),
        ("sat", "candidate_scores"),
        ("strict", "scene_holdout/candidate_scores"),
    ]:
        file = results / (path + ".csv")
        if file.exists():
            t = pd.read_csv(file)
            t = t[t.fold == "All"]
            if label == "nested":
                drone = data.get("drone", [])
                if {v["n"] for v in drone} != set(t.n):
                    raise ValueError("Regenerate the nested results for this sample")
                prior = next(v for v in drone if v["model"] == "prior")
                t = pd.concat([pd.DataFrame([prior]), t], ignore_index=True)
            if label == "drone":
                t = t[t.target == "species"]
                extra = results / "normalization.csv"
                if extra.exists():
                    a = pd.read_csv(extra)
                    a = a[
                        (a.fold == "All") & a.model.str.startswith(("ratio_", "rank_"))
                    ]
                    if set(zip(a.radius, a.n)) != set(zip(t.radius, t.n)):
                        raise ValueError(
                            "Regenerate the normalization scores for this sample"
                        )
                    t = pd.concat([t, a], ignore_index=True)
            data[label] = t[
                ["n", "correct", "model", "accuracy", "macro_f1"]
                + (["radius"] if label == "drone" else [])
            ].to_dict("records")
    payload = json.dumps(data, allow_nan=False, separators=(",", ":")).replace(
        "<", r"\u003c"
    )
    html = Path(__file__).with_name("review_bc.html").read_text(encoding="utf8")
    output.write_text(html.replace("__REVIEW_DATA__", payload), encoding="utf8")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path)
    p.add_argument("results", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    build(a.root, a.results, a.output)
