import csv
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from pyproj import Transformer

pts = list(csv.DictReader(Path("inputs/BC-plots.csv").read_text().splitlines()))
trans = Transformer.from_crs(3157, 4326, always_xy=True)
for s in ["093N", "094A", "094J"]:
    p = [r for r in pts if r["sheet"].startswith(s)]
    x, y = zip(*[trans.transform(float(t["utm10_e"]), float(t["utm10_n"])) for t in p])
    yr = p[0]["visit_date"][:4]
    box = ",".join(
        str(round(v, 2))
        for v in [min(x) - 0.03, min(y) - 0.03, max(x) + 0.03, max(y) + 0.03]
    )
    file = Path(s + ".json")
    if not file.exists():
        q = urlencode(
            {
                "collections": "sentinel-2-l2a",
                "bbox": box,
                "datetime": yr + "-05-01T00:00:00Z/" + yr + "-09-30T23:59:59Z",
                "limit": 100,
            }
        )
        try:
            u = "https://earth-search.aws.element84.com/v1/search?" + q
            print(u, flush=True)
            raw = urlopen(u, timeout=25).read()
            json.loads(raw)
            file.write_bytes(raw)
        except (OSError, ValueError) as e:
            print(str(e))
            continue
    data = json.loads(file.read_bytes())
    print(s, box, len(data["features"]), data.get("numberMatched"))
    for f in sorted(data["features"], key=lambda a: a["properties"]["eo:cloud_cover"])[
        :4
    ]:
        print(f["id"], f["properties"]["eo:cloud_cover"], f["assets"]["red"]["href"])
