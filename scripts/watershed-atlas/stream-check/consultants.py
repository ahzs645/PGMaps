"""Optional private check. Pass the normalized text of Table 8-6 and the atlas Parsnip CSV."""

import csv, sys, re, json
from pathlib import Path

text = " ".join(Path(sys.argv[1]).read_text().split())
matches = re.findall(
    r"(Confirmed Fish-Bearing|Unconfirmed Fish-Bearing|Non-Fish-Bearing|No Data \(Default Unconfirmed Fish-Bearing\)) ([\dA-Za-z-]+) (S[1-6]|HC[-_ ‐‑‒–—−]?NCD|NCD|NVC|-) ([\d,]+) ([\d,]+)",
    text,
)
rows = [
    dict(
        id=id, status=status, code=code, length=int(length.replace(",", "")), area=int(area.replace(",", ""))
    )
    for status, id, code, length, area in matches
]
assert len(rows) == len(set(r["id"] for r in rows)) == 139
# Rows and totals were rounded independently to whole metres and square metres.
assert abs(sum(r["length"] for r in rows) - 56534) <= 1
assert sum(r["area"] for r in rows) == 122013
with open(sys.argv[2], encoding="utf-8-sig") as file:
    pipes = [
        dict(
            id=r["site"],
            diameter=float(r["diameter_m"]),
            width=float(r["downstream_width_m"]) if r["downstream_width_m"] else None,
            ratio=float(r["reported_ratio"]),
        )
        for r in csv.DictReader(file)
    ]
Path(sys.argv[3], "consultants.json").write_text(json.dumps(dict(rows=rows, pipes=pipes)))
