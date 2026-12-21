"""Independently replay flow paths to group the review sites by first fish record."""

import csv
from collections import Counter
from math import hypot
from pathlib import Path

import numpy as np
import pandas as pd
from pyproj import Transformer

from prepare import manifest, scratch, t

NEIGHBOURS = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
to_lonlat = Transformer.from_crs(3153, 4326, always_xy=True).transform


def trace(p, info):
    w, h, x, y = info["grid"]
    f = scratch / str(p.site) / "flow"
    dirs = np.memmap(f, mode="r", dtype="u1", shape=(h, w))
    area = np.memmap(f, mode="r", dtype="<u4", offset=2 * w * h, shape=(h, w))
    nearby = []
    for dx in range(-15, 16):
        for dy in range(-15, 16):
            u, v = p.col + dx, p.row + dy
            if dx * dx + dy * dy <= 225 and dirs[v, u] != 254:
                nearby.append((min(int(area[v, u]), 10000), -(dx * dx + dy * dy), u, v))
    _, _, u, v = max(nearby, key=lambda k: k[:2])
    assert area[v, u] == p.cells and abs(hypot(u - p.col, v - p.row) - p.snap_m) < 0.001
    observations = [
        o
        for o in info["observations"]
        if o["kind"] == "fish"
        and o.get("POINT_TYPE_CODE") == "Observation"
        and o.get("SPECIES_CODE")
    ]
    lon, lat = to_lonlat(x + u + 0.5, y - v - 0.5)
    d = 0.0
    while d <= 2000:
        hits = [o for o in observations if hypot(o["col"] - u, o["row"] - v) <= 20]
        if hits:
            assert abs(p.fish_m - d) < 0.006, (p.site, p.k, p.fish_m, d)
            first = min(
                hits,
                key=lambda o: (
                    hypot(o["col"] - u, o["row"] - v),
                    o["FISH_OBSERVATION_POINT_ID"],
                ),
            )
            return {
                "longitude": round(lon, 6),
                "latitude": round(lat, 6),
                "fish_id": first["FISH_OBSERVATION_POINT_ID"],
                "fish_date": first["OBSERVATION_DATE"],
                "fish_code": first["SPECIES_CODE"],
                "contact_at_start": bool(d == 0),
            }
        dx, dy = NEIGHBOURS[dirs[v, u]]
        u += dx
        v += dy
        d = np.float32(d) + np.float32(hypot(dx, dy))
    raise AssertionError("Missing contact")


if __name__ == "__main__":
    with (t.archive / "areas.csv").open(encoding="utf-8-sig") as f:
        names = {
            int(r["oa_id"]): r["name"]
            for r in csv.DictReader(f)
            if r["oa_id"].isdigit()
        }
    df = pd.read_csv("review/measurements.csv")
    hits = df[df.fish_m >= 0].copy()
    info = {i: t.read(Path(f"prep/{i}.json")) for i in manifest}
    contacts = pd.DataFrame(
        [trace(p, info[p.site]) for p in hits.itertuples()], index=hits.index
    )
    hits = hits.join(contacts)
    hits["area"] = hits.site.map(names)
    hits["votes"] = hits[["rule", "shape", "trees"]].sum(axis=1).astype(int)
    hits["robust_trace"] = (hits.valid == 21) & (hits.edge == 0) & (hits.fish_m > 0)
    hits = hits.sort_values(
        ["votes", "robust_trace", "valid", "fish_m"],
        ascending=[False, False, False, True],
    )
    hits["first_for_record"] = ~hits.duplicated("fish_id")
    hits = hits[
        [
            "site",
            "area",
            "k",
            "longitude",
            "latitude",
            "votes",
            "fish_m",
            "fish_id",
            "fish_date",
            "fish_code",
            "contact_at_start",
            "edge",
            "valid",
            "robust_trace",
            "first_for_record",
            "rule",
            "shape",
            "trees",
        ]
    ]
    hits.to_csv("review/fish-links.csv", index=False)
    shortlist = hits[hits.votes == 3]
    shortlist.to_csv("review/Drainage-field-review.csv", index=False)
    for subset in (hits, shortlist, shortlist[shortlist.robust_trace]):
        print(
            len(subset),
            subset.fish_id.nunique(),
            subset.contact_at_start.sum(),
            dict(Counter(subset.area)),
        )
    print(shortlist.groupby("fish_id").size().sort_values(ascending=False).head(8))
