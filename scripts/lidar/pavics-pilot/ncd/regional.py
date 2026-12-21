"""Look for explicit historical classifications on the wider set of cached tiles."""

import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import shapely as sh
from rasterio.warp import transform_bounds

from prepare import manifest, t
from surveys import TABLES


def main():
    tiles = []
    bounds = []
    for i in manifest:
        for v in t.read(t.archive / "plans" / f"{i}.json")["tiles"]:
            tile = (
                t.archive
                / "products"
                / f"OA-{i:04d}"
                / "tiles"
                / (v["sheet"] + "_bem_chm.tif")
            )
            if not tile.exists():
                continue
            x, y, w, h = v["grid"]
            tiles.append((i, v))
            bounds.append(sh.box(x, y - h, x + w, y))
    tree = sh.STRtree(bounds)
    b = transform_bounds(3153, 4326, *sh.total_bounds(bounds))
    extent = "BBOX(GEOMETRY," + ",".join(f"{a:.7f}" for a in b) + ",'EPSG:4326')"
    print("cached", len(tiles), extent, flush=True)
    for kind, comment in [
        ("fiss", "SITE_COMMENTS"),
        ("psc", "ASSESSMENT_COMMENT"),
        ("hab", "HABCONF_COMMENTS"),
    ]:
        table, cols = TABLES[kind]
        terms = ["NCD", "non%class%drain", "HC-NCD"]
        if kind == "fiss":
            terms += ["S" + str(i) for i in range(1, 7)]
        condition = " OR ".join(f"{comment} ILIKE '%{v}%'" for v in terms)
        fs = []
        while True:
            params = {
                "service": "WFS",
                "request": "GetFeature",
                "version": "2.0.0",
                "outputFormat": "application/json",
                "srsName": "EPSG:4326",
                "typeName": "WHSE_FISH." + table,
                "propertyName": "GEOMETRY,OBJECTID," + cols,
                "count": 3000,
                "startIndex": len(fs),
                "sortBy": "OBJECTID",
                "CQL_FILTER": extent + " AND (" + condition + ")",
            }
            cache = Path(f"survey/extra-{kind}-{len(fs)}.json")
            if not cache.exists():
                with urlopen(
                    "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params),
                    timeout=120,
                ) as response:
                    raw = response.read()
                assert "features" in json.loads(raw)
                cache.write_bytes(raw)
            batch = t.read(cache)["features"]
            fs.extend(batch)
            if len(batch) < 3000:
                break
        rows = []
        counts = Counter()
        for f in fs:
            p = f["properties"]
            value = p[comment] or ""
            codes = re.findall(
                r"\b(?:HC[- ]?NCD|NCD|S[1-6]|non.?classified drainage)\b",
                value.upper(),
                re.IGNORECASE,
            )
            if not codes or not f["geometry"]:
                continue
            counts.update(set(codes))
            x, y = t.project(*f["geometry"]["coordinates"][:2])
            ix = tree.query(sh.Point(x, y))
            if len(ix) == 0:
                continue
            # Prefer the most interior available tile. Store each survey only once.
            k = max(
                sorted(ix), key=lambda k: bounds[k].boundary.distance(sh.Point(x, y))
            )
            i, v = tiles[k]
            rows.append(
                dict(
                    **p, site=i, sheet=v["sheet"], x=x, y=y, grid=v["grid"], codes=codes
                )
            )
        print(
            kind,
            len(fs),
            counts,
            len(rows),
            Counter(c for a in rows for c in set(a["codes"])),
            flush=True,
        )
        Path(f"regional-{kind}.json").write_text(json.dumps(rows))


if __name__ == "__main__":
    main()
