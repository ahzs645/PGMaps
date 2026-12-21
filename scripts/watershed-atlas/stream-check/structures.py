"""PSCIS assessment measurements and component scores for checking the closed-bottom width screen."""

import json, sys, urllib.parse, urllib.request
from pathlib import Path

folder = Path(sys.argv[1])
rows = []
while True:
    u = "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urllib.parse.urlencode(
        dict(
            service="WFS",
            version="2.0.0",
            request="GetFeature",
            typeName="WHSE_FISH.PSCIS_ASSESSMENT_SVW",
            outputFormat="application/json",
            srsName="EPSG:4326",
            count=5000,
            startIndex=len(rows),
            sortBy="OBJECTID",
            propertyName="OBJECTID,STREAM_CROSSING_ID,ASSESSMENT_ID,CROSSING_TYPE_CODE,CROSSING_SUBTYPE_CODE,DIAMETER_OR_SPAN,DOWNSTREAM_CHANNEL_WIDTH,STREAM_WIDTH_RATIO,STREAM_WIDTH_RATIO_SCORE,BARRIER_RESULT_CODE,FINAL_SCORE,CULVERT_SLOPE,CULVERT_SLOPE_SCORE,LENGTH_OR_WIDTH,CULVERT_LENGTH_SCORE,OUTLET_DROP,OUTLET_DROP_SCORE,CONTINUOUS_EMBEDDEDMENT_IND,EMBED_SCORE",
            CQL_FILTER="BBOX(GEOMETRY,-124.0,53.3,-121.5,54.6,'EPSG:4326')",
        )
    )
    batch = json.load(urllib.request.urlopen(u, timeout=120))["features"]
    rows.extend(f["properties"] for f in batch)
    if len(batch) < 5000:
        break
(folder / "structures.json").write_text(json.dumps(rows))
print(len(rows))
