"""Print only public RESULTS dates and candidate area sums for backtest-results.mts.

Keep the snapshot outside Git. No opening IDs, shapes or names are written. A
disturbance start is a date probe. The mapped units are not a verified cutblock.
"""
import datetime
import json
import urllib.parse
import urllib.request
from collections import defaultdict
from decimal import Decimal


def read_rows(layer, fields, condition):
    params = urllib.parse.urlencode({
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": f"pub:WHSE_FOREST_VEGETATION.RSLT_{layer}_SVW",
        "propertyName": ",".join(fields), "outputFormat": "application/json",
        "count": 5000, "CQL_FILTER": condition,
    })
    with urllib.request.urlopen("https://openmaps.gov.bc.ca/geo/pub/wfs?" + params, timeout=60) as result:
        page = json.load(result, parse_float=Decimal)
    if page.get("numberMatched") != len(page["features"]):
        raise ValueError(f"Incomplete {layer} read")
    return [{k: f["properties"][k] for k in fields} for f in page["features"]]


def sample():
    openings = read_rows("OPENING", ["OPENING_ID", "DISTURBANCE_START_DATE"],
                         "BBOX(GEOMETRY,-123.15,53.8,-122.55,54.15,'EPSG:4326') "
                         "AND DISTURBANCE_START_DATE >= '2014-01-01' "
                         "AND DISTURBANCE_START_DATE < '2026-01-01' AND DISTURBANCE_END_DATE IS NOT NULL")
    dates = {int(r["OPENING_ID"]): datetime.date.fromisoformat(r["DISTURBANCE_START_DATE"][:10]).isoformat()
             for r in openings}
    if not dates or len(dates) != len(openings):
        raise ValueError("Empty or duplicate openings")
    ids = sorted(dates)
    units = defaultdict(list)
    seen = set()
    for i in range(0, len(ids), 100):
        batch = ids[i:i + 100]
        rows = read_rows("STANDARDS_UNIT", ["OPENING_ID", "STOCKING_STANDARD_UNIT_ID", "NET_AREA", "REGEN_OBLIGATION_IND"],
                         "OPENING_ID IN (" + ",".join(map(str, batch)) + ")")
        for row in rows:
            uid = int(row["STOCKING_STANDARD_UNIT_ID"])
            oid = int(row["OPENING_ID"])
            if uid in seen or oid not in batch:
                raise ValueError("Duplicate unit or unmatched opening")
            seen.add(uid)
            units[oid].append(row)

    sample_rows = []
    for oid, date in dates.items():
        rows = units[oid]
        # Avoid partial sums and mixed obligations. Sum decimals before converting to a JS number.
        usable = rows and all(r["REGEN_OBLIGATION_IND"] == "Y" and r["NET_AREA"] is not None
                              and r["NET_AREA"] > 0 for r in rows)
        area = float(sum(r["NET_AREA"] for r in rows)) if usable else None
        sample_rows.append({"date": date, "units": len(rows), "candidateHa": area})
    return sorted(sample_rows, key=lambda r: (r["date"], r["units"], r["candidateHa"] or 0))


if __name__ == "__main__":
    print(json.dumps(sample(), indent=2, allow_nan=False))
