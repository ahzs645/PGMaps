"""Aggregate paired observations and retain the omitted cases alongside the predictions."""

from pathlib import Path
import csv, json, sys
from statistics import median, mean

folder = Path(sys.argv[1])


def read(name):
    return json.loads((folder / f"{name}.json").read_text())


def save(name, rows):
    with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8-sig") as dest:
        writer = csv.DictWriter(dest, fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
        writer.writeheader()
        writer.writerows(rows)


sites = read("sites")
save("sites", sites)
if (folder / "sections.json").exists():
    save("sections", read("sections"))
paired = [r for r in sites if r.get("fwa") and r.get("dem")]
assert len({r["id"] for r in sites}) == len(sites)
assert paired
rows = []
for label, sample in [
    ("All pairs", paired),
    ("Nearest line within 15 m", [r for r in paired if r["distanceM"] <= 15]),
    ("Edge or no-data upstream", [r for r in paired if r["limited"]]),
    ("Interior", [r for r in paired if not r["limited"]]),
    ("Near class threshold", [r for r in paired if r["near"]]),
    ("Away from thresholds", [r for r in paired if not r["near"]]),
]:
    if not sample:
        continue
    for key in ["fwa", "dem"]:
        ids = set(r["segment"] for r in sample)
        hits = [int(r[key] == r["field"]) for r in sample]
        ratios = [r[key + "M"] / r["fieldM"] for r in sample]
        rows.append(
            dict(
                group=label,
                area=key,
                n=len(sample),
                matches=sum(hits),
                accuracy=mean(hits),
                segments=len(ids),
                segment_average=mean(
                    mean(r[key] == r["field"] for r in sample if r["segment"] == s) for s in ids
                ),
                measured_at_least_1_5=sum(r["fieldM"] >= 1.5 for r in sample),
                underestimated_as_S4=sum(r["fieldM"] >= 1.5 and r[key] == "S4" for r in sample),
                median_ratio=median(ratios),
                median_error_factor=median(max(x, 1 / x) for x in ratios),
            )
        )
save("comparison", rows)
pipes = read("psc-pipes")
save(
    "psc-pipes",
    [
        {
            **{k: v for k, v in r.items() if k not in ("calculated", "recorded")},
            **{f"{t}_{k}": v for t in ("recorded", "calculated") for k, v in r[t].items()},
        }
        for r in pipes
    ],
)
counts = []
for field in ["width", "length", "slope", "drop"]:
    group = [r for r in pipes if r["calculated"][field] is not None and r["recorded"][field] is not None]
    counts.append(
        dict(
            component=field,
            paired=len(group),
            equal=sum(r["calculated"][field] == r["recorded"][field] for r in group),
            unpaired=len(pipes) - len(group),
        )
    )
save("passage", counts)
if (folder / "report-checks.json").exists():
    data = read("report-checks")
    save("segment-check", data["reaches"])
    save("pipe-check", data["culverts"])
print("Paired", len(paired), "of", len(sites))
print(
    "Terrain points with at least 0.1, 1 and 2 ha upstream",
    *[sum(r.get("demHa", 0) >= t for r in sites) for t in [0.1, 1, 2]],
)
print(
    "Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL). Contains information licensed under the Open Government Licence – British Columbia."
)
