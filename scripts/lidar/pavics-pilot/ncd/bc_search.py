"""Inventory province-wide field narratives, separately from assigning site labels."""

import json
import re
import time
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

SOURCES = {
    "fiss": (
        "FISS_STREAM_SAMPLE_SITES_SP",
        "SITE_COMMENTS",
        "SURVEY_DATE",
        "STREAM_SAMPLE_SITE_ID",
        "VISIBLE_CHANNEL_IND,TRIMMED_WATERSHED_CODE,NEW_WATERSHED_CODE",
    ),
    "psc": (
        "PSCIS_ASSESSMENT_SVW",
        "ASSESSMENT_COMMENT",
        "ASSESSMENT_DATE",
        "STREAM_CROSSING_ID",
        "ASSESSMENT_ID,LOCATION_CONFIDENCE_IND",
    ),
    "hab": (
        "PSCIS_HABITAT_CONFIRMATION_SVW",
        "HABCONF_COMMENTS",
        "ASSMT_DATE",
        "STREAM_CROSSING_ID",
        "HABCONF_VERIFIED_HABITAT_IND",
    ),
}


def query(k, table, case, where, cols):
    start = 0
    while True:
        file = Path(f"source/{k}-{case}-{start}.json")
        if not file.exists():
            params = {
                "service": "WFS",
                "version": "2.0.0",
                "request": "GetFeature",
                "typeName": "WHSE_FISH." + table,
                "srsName": "EPSG:4326",
                "outputFormat": "application/json",
                "count": 2000,
                "startIndex": start,
                "sortBy": "OBJECTID",
                "propertyName": cols,
                "CQL_FILTER": where,
            }
            for i in range(3):
                try:
                    with urlopen(
                        "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params),
                        timeout=150,
                    ) as response:
                        raw = response.read()
                    if not raw.lstrip().startswith(b"{"):
                        raise ValueError(raw[:440])
                    assert "features" in json.loads(raw)
                    file.write_bytes(raw)
                    break
                except (OSError, ValueError):
                    if i == 2:
                        raise
                    time.sleep(2 + i)
        data = json.loads(file.read_bytes())
        batch = data["features"]
        yield from batch
        start += len(batch)
        if len(batch) < 2000:
            assert str(data.get("numberMatched", start)) in ("unknown", str(start))
            break


def inventory(k):
    table, comment, date, ident, extra = SOURCES[k]
    rows = {}
    base = f"GEOMETRY,OBJECTID,{comment},{date},{ident},{extra}"
    for case, terms in [
        ("drains", ["NCD", "N.C.D", "non%class%drain", "hydrol%connect"]),
        ("streams", ["S" + str(n) for n in range(1, 7)]),
    ]:
        cond = " OR ".join(f"{comment} ILIKE '%{s}%'" for s in terms)
        where = "(" + cond + ")"
        if case == "streams":
            where += f" AND {date} >= 2003-01-01T00:00:00Z"
        for f in query(k, table, case, where, base):
            p = f["properties"]
            if not f.get("geometry"):
                continue
            note = " ".join((p[comment] or "").split())
            matches = re.findall(
                r"\b(?:HC[ _\-‐‑–]?NCD|N\.?C\.?D[S]?|S[1-6]|NON[ -]?CLASS(?:IFIED)? DRAINAGE[S]?|HYDROLOGICALLY CONNECTED)\b",
                note.upper(),
            )
            if not matches:
                continue
            rows[p["OBJECTID"]] = {
                "src": k,
                "id": p[ident],
                "oid": p["OBJECTID"],
                "date": p[date] or "",
                "codes": sorted(set(matches)),
                "comment": note,
                "xy": f["geometry"]["coordinates"][:2],
                "branch": "-".join(
                    (
                        p.get("TRIMMED_WATERSHED_CODE")
                        or p.get("NEW_WATERSHED_CODE")
                        or ""
                    ).split("-")[:3]
                ),
                "quality": p.get("LOCATION_CONFIDENCE_IND"),
            }
        Path(f"source/{k}-index.json").write_text(json.dumps(list(rows.values())))
        print(
            k,
            case,
            len(rows),
            Counter(
                "HC"
                if any(v.startswith("HC") for v in r["codes"])
                else "drain"
                if any(v.startswith("N") for v in r["codes"])
                else "other"
                for r in rows.values()
                if r["date"] >= "2003"
            ),
            flush=True,
        )


if __name__ == "__main__":
    Path("source").mkdir(exist_ok=True)
    for kind in SOURCES:
        inventory(kind)
