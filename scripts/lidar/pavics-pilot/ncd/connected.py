"""Check public narrative fields for alternative spellings of connected drainage."""

from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from prepare import t
from surveys import TABLES

# Outward-rounded geographic envelope of the cached regional sheets.
BBOX = "BBOX(GEOMETRY,-125.89,53.08,-123.36,55.30,'EPSG:4326')"
if __name__ == "__main__":
    for kind, field in [
        ("fiss", "SITE_COMMENTS"),
        ("psc", "ASSESSMENT_COMMENT"),
        ("hab", "HABCONF_COMMENTS"),
    ]:
        where = " OR ".join(
            f"{field} ILIKE '%{term}%'"
            for term in [
                "HC%NCD",
                "hydrol%connect",
                "connected%drain",
                "drain%fish%barrier",
                "non%class%connect",
            ]
        )
        params = {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeName": "WHSE_FISH." + TABLES[kind][0],
            "outputFormat": "application/json",
            "count": 5000,
            "propertyName": "OBJECTID," + field,
            "CQL_FILTER": BBOX + " AND (" + where + ")",
        }
        cache = Path(f"survey/connected-{kind}.json")
        if not cache.exists():
            with urlopen(
                "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params),
                timeout=60,
            ) as r:
                cache.write_bytes(r.read())
        data = t.read(cache)["features"]
        assert len(data) < 5000
        print(kind, len(data))
        for row in data[:10]:
            print(
                row["properties"]["OBJECTID"],
                row["properties"][field][:160].replace("\n", " "),
            )
