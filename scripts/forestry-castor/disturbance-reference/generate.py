#!/usr/bin/env python3
"""Independent reference cases for disturbanceCastor's distAnalysis.

Executes the SQL extracted from the pinned upstream R file with Python's SQLite,
then repeats the data.table steps (NA-as-false row filters, RANN::nn2 nearest
distances by brute force, Filter + full_join leaving a group's missing count NA)
in plain Python. No TypeScript, R or network is used. See README.md.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import re
import sqlite3
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "upstream-disturbanceCastor.R"
SOURCE_SHA = "4c336c56c6a239dd26b31cf0314037c3ab8aaae8f8cd0fdaf610a0a799d03762"
OUT = HERE / "disturbance-reference.json"
SIZE = 16
CELL = 100.0
TIMES = [0, 10, 40]
RECOVERY = 40


def upstream_query() -> str:
    text = SOURCE.read_bytes()
    if hashlib.sha256(text).hexdigest() != SOURCE_SHA:
        raise ValueError("Pinned disturbanceCastor.R checksum differs")
    match = re.search(r'dbGetQuery\(sim\$castordb, paste0\((".*?")\)\)\)', text.decode())
    if not match:
        raise ValueError("distAnalysis query not found")
    # Resolve paste0: string literals joined with the two R expressions it interpolates.
    parts = re.findall(r'"((?:[^"\\]|\\.)*)"|(time\(sim\)\*sim\$updateInterval)|(P\(sim, "recovery", "disturbanceCastor"\))', match.group(1))
    sql = []
    for literal, elapsed, recovery in parts:
        sql.append(literal if literal else "{elapsed}" if elapsed else "{recovery}")
    return "".join(sql)


def landscape(rng: random.Random) -> list[dict]:
    cells = []
    for row in range(SIZE):
        for col in range(SIZE):
            pixelid = row * SIZE + col + 1
            habitat = None if col >= 13 else ("herd" if col < 7 else "matrix")
            road_type, road_status = None, None
            if row == 3 and col < 8:
                road_type, road_status = 1, rng.choice([-30, -5, 0, 5])
            if col == 11 and row > 12:
                road_type, road_status = 0, None  # permanent road
            cells.append(
                {
                    "pixelid": pixelid,
                    "x": col * CELL + CELL / 2,
                    "y": -(row * CELL + CELL / 2),
                    "compartid": "A" if row < 8 else "B",
                    "treed": 0 if rng.random() < 0.1 else 1,
                    "critical_hab": habitat,
                    "blockid": rng.choice([1, 2, 3]) if rng.random() < 0.15 else 0,
                    "age": None if rng.random() < 0.05 else rng.choice([0, 5, 15, 25, 35, 45, 70, 90, 120]),
                    "roadtype": road_type,
                    "roadstatus": road_status,
                    "perm_dist": 1 if (row == 0 and col == 0) else 0,
                }
            )
    return cells


def ages_at(cells: list[dict], elapsed: int, rng: random.Random) -> list:
    out = []
    for cell in cells:
        age = cell["age"]
        if age is None:
            out.append(None)
        elif elapsed and rng.random() < 0.04:
            out.append(0)  # harvested this period
        else:
            out.append(age + elapsed)
    return out


def nearest(points: list[dict], sources: list[dict]) -> list[float]:
    return [min(math.hypot(p["x"] - s["x"], p["y"] - s["y"]) for s in sources) for p in points]


def analyse(cells: list[dict], ages: list, elapsed: int, sql: str) -> dict:
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE pixels (pixelid integer, age numeric, blockid integer, roadtype integer, roadstatus integer, perm_dist integer)")
    db.executemany(
        "INSERT INTO pixels VALUES (?,?,?,?,?,?)",
        [(c["pixelid"], a, c["blockid"], c["roadtype"], c["roadstatus"], c["perm_dist"]) for c, a in zip(cells, ages)],
    )
    query = sql.replace("{elapsed}", str(elapsed)).replace("{recovery}", str(RECOVERY))
    dist = {r[3]: {"age": r[0], "blockid": r[1], "road_dist": r[2]} for r in db.execute(query)}
    pts = []
    for cell in cells:
        joined = dist.get(cell["pixelid"], {"age": None, "blockid": None, "road_dist": None})
        pts.append({**cell, **joined})

    def gt(value, bound):
        return value is not None and value > bound

    def cut(p, low, high):
        return gt(p["blockid"], 0) and p["age"] is not None and low <= p["age"] <= high

    def road(p):
        return gt(p["road_dist"], 0)

    groups: dict[tuple, dict] = {}

    def count(name, predicate):
        for p in pts:
            if p["critical_hab"] is not None and predicate(p):
                key = (p["compartid"], p["critical_hab"])
                groups.setdefault(key, {})
                groups[key][name] = groups[key].get(name, 0) + 1

    count("total_area", lambda p: p["treed"] == 1)
    count("cut20", lambda p: cut(p, 0, 20))
    count("cut40", lambda p: cut(p, 0, 40))
    count("cut80", lambda p: cut(p, 0, 80))
    count("cut10_40", lambda p: cut(p, 10, 40))

    def buffer_pass(source_rule, buffers):
        sources = [p for p in pts if source_rule(p)]
        others = [p for p in pts if not source_rule(p)]
        for p, d in zip(others, nearest(others, sources)):
            p["d"] = d
        for p in sources:
            p["d"] = 0.0
        for name, test in buffers:
            count(name, lambda p, test=test: test(p["d"]))
        return {p["pixelid"]: p["d"] for p in pts}

    road_distance = buffer_pass(road, [("road50", lambda d: d == 0), ("road250", lambda d: d <= 250), ("road500", lambda d: d <= 500), ("road750", lambda d: d <= 750)])
    buffer_pass(lambda p: road(p) or cut(p, 0, 40), [("c40r50", lambda d: d == 0), ("c40r250", lambda d: d <= 250), ("c40r500", lambda d: d <= 500), ("c40r750", lambda d: d <= 750)])
    buffer_pass(lambda p: road(p) or cut(p, 10, 40), [("c10_40r50", lambda d: d == 0), ("c10_40r500", lambda d: d <= 500)])
    buffer_pass(lambda p: road(p) or cut(p, 0, 20), [("c20r50", lambda d: d == 0), ("c20r250", lambda d: d < 250), ("c20r500", lambda d: d < 500), ("c20r750", lambda d: d < 750)])
    dist80 = buffer_pass(lambda p: road(p) or cut(p, 0, 80), [("c80r50", lambda d: d == 0), ("c80r250", lambda d: d <= 250), ("c80r500", lambda d: d <= 500), ("c80r750", lambda d: d <= 750)])
    names = ["total_area", "cut20", "cut40", "cut80", "cut10_40", "road50", "road250", "road500", "road750", "c20r50", "c20r250", "c20r500", "c20r750", "c40r50", "c40r250", "c40r500", "c40r750", "c80r50", "c80r250", "c80r500", "c80r750", "c10_40r50", "c10_40r500"]
    rows = [
        {"compartment": k[0], "critical_hab": k[1], "timeperiod": elapsed, **{n: v.get(n) for n in names}}
        for k, v in sorted(groups.items())
    ]
    return {
        "elapsed": elapsed,
        "rows": rows,
        "dist": [round(dist80[c["pixelid"]], 1) for c in cells],
        "roadDistance": [round(road_distance[c["pixelid"]], 1) for c in cells],
    }


def generate() -> dict:
    sql = upstream_query()
    rng = random.Random(20261220)
    cells = landscape(rng)
    states = []
    for elapsed in TIMES:
        ages = ages_at(cells, elapsed, rng)
        states.append({"ages": ages, **analyse(cells, ages, elapsed, sql)})
    columns = ["pixelid", "x", "y", "compartid", "treed", "critical_hab", "blockid", "roadtype", "roadstatus", "perm_dist"]
    return {
        "source": "bcgov/disturbanceCastor@d3201b5f95477b443885eaa39ae10e1feb58f270 disturbanceCastor.R distAnalysis",
        "sql": sql,
        "recovery": RECOVERY,
        "cells": {name: [c[name] for c in cells] for name in columns},
        "states": states,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    text = json.dumps(generate(), separators=(",", ":")) + "\n"
    if args.check:
        if OUT.read_text() != text:
            raise SystemExit("disturbance-reference.json is out of date")
        print("disturbance reference matches")
    else:
        OUT.write_text(text)
        print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
