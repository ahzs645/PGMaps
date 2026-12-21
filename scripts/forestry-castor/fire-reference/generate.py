#!/usr/bin/env python3
"""Independent reference cases for fireCastor's vegetation classes and ignition-escape model.

The vegetation SQL is extracted from the pinned R excerpt and run in Python's SQLite; the
escape logit is the R expression text itself, with its training means/sds parsed from the
same excerpt, evaluated by Python. No TypeScript, R or network is used.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import re
import sqlite3
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "upstream-fireCastor-escape.R"
SOURCE_SHA = "d664f07d82e4d8618ce1f3438f9b8e8cf23fb8706db334296156d4026bc8be11"
OUT = HERE / "fire-reference.json"


def source() -> str:
    text = SOURCE.read_bytes()
    if hashlib.sha256(text).hexdigest() != SOURCE_SHA:
        raise ValueError("Pinned fireCastor excerpt checksum differs")
    return text.decode()


def veg_sql(r: str) -> str:
    match = re.search(r'dbGetQuery\(sim\$castordb, "(SELECT pixelid, frt.*?FROM pixels)"\)', r, re.S)
    if not match:
        raise ValueError("vegetation query not found")
    return match.group(1)


def scaling(r: str) -> dict[str, float]:
    return {name: float(value) for name, value in re.findall(r"^\s*(mean_\w+|sd_\w+)\s*<-\s*(-?[\d.]+)", r, re.M)}


def escape_expression(r: str) -> str:
    match = re.search(r"logit_P_escape :=(.*?)\n\s*\]", r, re.S)
    if not match:
        raise ValueError("escape expression not found")
    lines = [line.split("#")[0] for line in match.group(1).splitlines()]
    return " ".join(line.strip() for line in lines if line.strip())


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    r = source()
    sql, scale, expression = veg_sql(r), scaling(r), escape_expression(r)

    db = sqlite3.connect(":memory:")
    db.execute(
        "CREATE TABLE pixels (pixelid integer, frt integer, height numeric, age numeric, dist_infra numeric, slope numeric, "
        "aspect_cardinal text, zone text, basalarea numeric, dec_pcnt numeric, bclcs_level_1 text)"
    )
    stands = list(
        itertools.product([None, 2.0, 4.0], [None, 7.9, 8.0], [None, 0.0, 0.25, 0.75, 0.9], ["V", "N", None])
    )
    db.executemany(
        "INSERT INTO pixels VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [(i + 1, 5, h, 50, 0, 0, "N", "SBS", ba, dec, v) for i, (h, ba, dec, v) in enumerate(stands)],
    )
    # The query as written; inputs the query does not return are read from the table.
    cursor = db.execute(sql)
    names = [d[0] for d in cursor.description]
    vegetation = []
    for row in cursor:
        rec = dict(zip(names, row))
        dec, bclcs = db.execute("SELECT dec_pcnt, bclcs_level_1 FROM pixels WHERE pixelid = ?", (rec["pixelid"],)).fetchone()
        vegetation.append(
            {
                "height": rec["height"],
                "basalArea": rec["basalarea"],
                "deciduous": dec,
                "vegetated": None if bclcs is None else bclcs == "V",
                "vegCategory": rec["veg_cat"],
            }
        )

    cases = []
    climates = [(-3.781409, -1.543075, 3.266183), (-8.0, -6.0, -20.0), (0.5, 3.0, 40.0)]
    for road, age, veg, frt, climate in itertools.product([0, 150, 2500, 20000], [0, 45, 180], [None, 1, 2, 3, 4, 5, 6], [5, 9, 12, 15], climates):
        if (road + age + (veg or 0) + frt + int(climate[0])) % 9:
            continue  # a spread-out subset keeps the fixture small
        env = {
            "log_road_scale": (math.log(road + 1) - scale["mean_log_road"]) / scale["sd_log_road"],
            "proj_age_1_scale": (age - scale["mean_proj_age_1"]) / scale["sd_proj_age_1"],
            "cmi_min_diff_scale": (climate[0] - scale["mean_cmi_min_diff"]) / scale["sd_cmi_min_diff"],
            "cmi04_05_diff_scale": (climate[1] - scale["mean_cmi04_05_diff"]) / scale["sd_cmi04_05_diff"],
            "ppt_06_diff_scale": (climate[2] - scale["mean_ppt_06_diff"]) / scale["sd_ppt_06_diff"],
            # data.table's `[veg_cat==k, :=1]` leaves an NA class at 0 in every dummy.
            **{f"veg_cat{k}": 1 if veg == k else 0 for k in (2, 3, 4, 5)},
            **{f"frt{k}": 1 if frt == k else 0 for k in (5, 7, 9, 10, 11, 12, 13, 14, 15)},
        }
        logit = eval(expression, {"__builtins__": {}}, env)  # noqa: S307 - the pinned R expression, numbers and names only
        probability = 0.0 if veg == 6 else math.exp(logit) / (1 + math.exp(logit))
        cases.append({"roadDistance": road, "age": age, "vegCategory": veg, "frt": frt, "climate": list(climate), "logit": round(logit, 12), "probability": round(probability, 14)})

    fixture = {
        "source": "bcgov/fireCastor@010df7eebdfa612f1d9d5d51f4391d84257abbf1 fireCastor.R lines 573-697",
        "expression": expression,
        "vegetation": vegetation,
        "escape": cases,
    }
    text = json.dumps(fixture, separators=(",", ":")) + "\n"
    if args.check:
        if OUT.read_text() != text:
            raise SystemExit("fire-reference.json is out of date")
        print("fire reference matches")
    else:
        OUT.write_text(text)
        print(f"wrote {OUT}: {len(vegetation)} vegetation rows, {len(cases)} escape cases")


if __name__ == "__main__":
    main()
