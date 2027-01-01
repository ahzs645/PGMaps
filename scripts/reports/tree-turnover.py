"""Make the PGMaps report snapshot from the BC feasibility study's unit_intervals.csv.

Run with Python 3.10+. Only publish study-unit totals. Do not include the source
site numbers, plot coordinates, names, tenure descriptions or individual trees.
"""
import csv
import json
import math
import sys
from itertools import groupby
from pathlib import Path

DEST = Path(__file__).resolve().parents[2] / "src/pages/dev-reports/tree-turnover/intervals.json"
FORESTS = {"gymnosperm": "conifer", "angiosperm": "broadleaf", "mixed": "mixed"}


def census(row):
    start, end, n0, ns, n1 = (int(row[k]) for k in ("year0", "year1", "n0", "ns", "n1"))
    if n0 - ns != int(row["deaths"]) or n1 - ns != int(row["recruits"]):
        raise ValueError(f"Unresolved tree counts at {row['unit']} in {start}")
    mortality = 100 * math.log(n0 / ns) / (end - start)
    recruitment = 100 * math.log(n1 / ns) / (end - start)
    rates = (mortality, recruitment, (mortality + recruitment) / 2)
    for name, rate in zip(("m_pct", "r_pct", "turn_pct"), rates):
        if not math.isclose(float(row[name]), rate, abs_tol=1e-8):
            raise ValueError(f"Rate mismatch at {row['unit']} in {start} ({name})")
    return dict(start=start, end=end, initial=n0, survivors=ns, final=n1,
                basalArea=float(row["ba0_ha"]), temperature=float(row["tmean_c"]),
                balance=float(row["cwb_mm"]), pest={"True": True, "False": False}[row["pest_flag"]])


def snapshot(source):
    with source.open(encoding="utf-8-sig", newline="") as file:
        rows = sorted(csv.DictReader(file), key=lambda r: (r["unit"], int(r["year0"])))
    members = set()
    output = []
    for number, (name, group) in enumerate(groupby(rows, key=lambda r: r["unit"]), 1):
        visits = list(group)
        row = visits[0]
        for key in ("members", "n_sites", "bec", "first_class", "area_ha", "cell"):
            if any(r[key] != row[key] for r in visits):
                raise ValueError(f"{key} changed in {name}")
        sites = set(row["members"].split())
        if len(sites) != int(row["n_sites"]) or members & sites:
            raise ValueError(f"Duplicate or missing site in {name}")
        members.update(sites)
        unit = dict(unit=f"U{number:03}", sites=len(sites), area=float(row["area_ha"]),
                    zone=row["bec"], forest=FORESTS[row["first_class"]], cell=int(row["cell"]),
                    intervals=[census(r) for r in visits])
        output.append(json.dumps(unit, allow_nan=False, separators=(",", ":")))
    if (len(rows), len(output), len(members)) != (801, 266, 1030):
        raise ValueError("Different input release. Recheck study coverage and update the report first.")
    return "[\n" + ",\n".join(output) + "\n]\n"


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 scripts/reports/tree-turnover.py derived/unit_intervals.csv")
    DEST.write_text(snapshot(Path(sys.argv[1])), encoding="utf-8")
