"""Separate sensitivity check. BCER permit codes are not independent field truth."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from time import perf_counter
from urllib.parse import urlencode

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

import bc_terrain as bt
from bc_compare import load
from evaluate import features, grouped, metrics, rule
from prepare import t

OUT = Path("permit_check")


def candidates():
    cache = OUT / "permits.json"
    if not cache.exists():
        params = {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeName": "WHSE_MINERAL_TENURE.OG_STREAM_IMPACT_PERMIT_SP",
            "propertyName": "OBJECTID,OG_STREAM_IMPACT_PERMIT_ID,SHAPE,STREAM_RIPARIAN_CLASS_CODE,ACTIVITY_APPROVAL_DATE,DATA_SOURCE",
            "srsName": "EPSG:4326",
            "count": 7000,
            "sortBy": "OBJECTID",
            "outputFormat": "application/json",
            "CQL_FILTER": "ACTIVITY_APPROVAL_DATE >= 2024-01-01T00:00:00Z AND ACTIVITY_APPROVAL_DATE < 2027-01-01T00:00:00Z AND STATUS='Approved' AND STREAM_RIPARIAN_CLASS_CODE IN ('NCD','S1','S2','S3','S4','S5','S6')",
        }
        import json

        d = json.loads(
            bt.fetch("https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params))
        )
        assert len(d["features"]) == int(d["numberMatched"]) < 7000
        t.save(cache, d)
    rows = []
    for f in t.read(cache)["features"]:
        p = f["properties"]
        if not f.get("geometry"):
            continue
        xy = f["geometry"]["coordinates"][:2]
        x, y = t.project(*xy)
        rows.append(
            {
                "src": "permit",
                "id": p["OG_STREAM_IMPACT_PERMIT_ID"],
                "oid": p["OBJECTID"],
                "source": p["DATA_SOURCE"],
                "date": p["ACTIVITY_APPROVAL_DATE"],
                "target": int(p["STREAM_RIPARIAN_CLASS_CODE"] == "NCD"),
                "branch": "",
                "site": -2,
                "x": x,
                "y": y,
                "xy": xy,
            }
        )
    return rows


def paired(rows, limit):
    pts = np.array([[r["x"], r["y"]] for r in rows])
    dist = cKDTree(pts)
    excluded = set()
    for i, j in dist.query_pairs(50):
        if rows[i]["target"] != rows[j]["target"]:
            excluded.update([i, j])
    keep = []
    for i, r in sorted(enumerate(rows), key=lambda item: item[1]["date"], reverse=True):
        if i in excluded:
            continue
        keep.append(r)
        excluded.update(dist.query_ball_point(pts[i], 50))
    pairs = []
    controls = [r for r in keep if r["target"] == 0]
    for r in keep:
        if r["target"] != 1:
            continue
        possible = [
            (np.hypot(p["x"] - r["x"], p["y"] - r["y"]), i)
            for i, p in enumerate(controls)
            if p["source"] == r["source"]
        ]
        if not possible:
            continue
        distance, idx = min(possible)
        if distance > 30000:
            continue
        other = controls.pop(idx)
        for record in (r, other):
            record["pair"] = len(pairs)
        pairs.append((r, other))
        if limit and len(pairs) >= limit:
            break
    return [r for pair in pairs for r in pair]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--all-pairs", action="store_true")
    full = parser.parse_args().all_pairs
    out = Path("permit_full") if full else OUT
    out.mkdir(exist_ok=True)
    start = perf_counter()
    OUT.mkdir(exist_ok=True)
    bt.CACHE = OUT / "cache"
    bt.CACHE.mkdir(exist_ok=True)
    hist, core = load()
    public = pd.read_csv("bc_review/station-audit.csv")
    ids = set(
        zip(public.src[public.excluded.isna()], public.id[public.excluded.isna()])
    )
    bc = features(
        pd.DataFrame(
            [
                r
                for r in t.read(Path("bc_extended.json"))["rows"]
                if (r["src"], r["id"]) in ids and "reason" not in r
            ]
        )
    )
    bc["site"] = -1
    assert len(bc) == len(ids)
    base = cKDTree(pd.concat([hist, core, bc])[["x", "y"]])
    rows = candidates()
    eligible = [
        r
        for r in rows
        if r["source"] in ("GPSD", "GPSND") and base.query([r["x"], r["y"]])[0] > 5000
    ]
    print(
        "approved",
        len(rows),
        sum(r["target"] for r in rows),
        "gps outside",
        len(eligible),
    )
    jobs = bt.match(eligible, 5)
    matched = [r for r in eligible if "reason" not in r]
    selected = paired(matched, None if full else 60)
    if full:
        bt.CACHE = out / "cache"
        bt.CACHE.mkdir(exist_ok=True)
    jobs = {url: [p for p in batch if "pair" in p] for url, batch in jobs.items()}
    jobs = {url: batch for url, batch in jobs.items() if batch}
    print(
        "matched",
        len(matched),
        Counter(r["target"] for r in matched),
        "pairs",
        len(selected) // 2,
        "tiles",
        len(jobs),
    )
    with ProcessPoolExecutor(3) as pool:
        labels = [
            r
            for group in pool.map(bt.process, jobs.items())
            for r in group
            if "reason" not in r
        ]
    counts = Counter(r["pair"] for r in labels)
    assert len(set(counts)) >= 5, "Insufficient paired terrain"
    valid = features(
        pd.DataFrame(
            sorted(
                [r for r in labels if counts[r["pair"]] == 2],
                key=lambda r: (r["pair"], r["target"]),
            )
        )
    )
    assert len(valid) >= 10 and valid.enough.all()
    print("used", len(valid), valid.date.str[:4].value_counts().to_dict())
    valid[
        ["id", "pair", "source", "date", "target", "sheet", "year", "edge", "valid"]
    ].to_csv(out / "sample.csv", index=False)
    summary = {
        "count": len(rows),
        "ncd": sum(r["target"] for r in rows),
        "gps_outside": len(eligible),
        "matched": len(matched),
        "tiles": len(jobs),
        "pairs": len(valid) // 2,
        "dates": valid.date.nunique(),
        "included_sheets": valid.sheet.nunique(),
        "terrain_s": perf_counter() - start,
    }
    for scope, frame in [("field", hist), ("lines", core)]:
        frame["rule"] = rule(frame)
        summary[scope] = {}
        for name, train in [
            ("permits", valid),
            ("plus_permits", pd.concat([hist, bc, valid], ignore_index=True)),
        ]:
            s, folds, seconds = grouped(train, frame)
            assert s.notna().equals(frame.enough)
            frame[name] = s.ge(0.5).astype(float).where(s.notna())
            record = {
                "seconds": seconds,
                "flags": int(frame[name].sum()),
                "folds": folds,
            }
            if scope == "field":
                record.update(metrics(hist.target, frame[name]))
            print(name, scope, {k: v for k, v in record.items() if k != "folds"})
            summary[scope][name] = record
        keys = (
            ["site", "k"]
            if scope == "lines"
            else ["site", "STREAM_SAMPLE_SITE_ID", "target"]
        )
        frame[[*keys, "rule", "permits", "plus_permits"]].to_csv(
            out / f"{scope}.csv", index=False
        )
    summary["total_s"] = perf_counter() - start
    t.save(out / "summary.json", summary)


if __name__ == "__main__":
    main()
