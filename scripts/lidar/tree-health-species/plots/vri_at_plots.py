"""The BC forest inventory (VRI) polygon under each plot."""

import workdir  # noqa: F401  moves to TREE_WORK

import glob, json, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor as T
from pyproj import Transformer

M = [json.load(open(f)) for f in sorted(glob.glob("field/*.json"))]
to = Transformer.from_crs(4326, 3005, always_xy=True)
P = ["FEATURE_ID", "BCLCS_LEVEL_2", "REFERENCE_YEAR", "PROJECTED_DATE", "INVENTORY_STANDARD_CD"] + [
    f"SPECIES_{k}_{i}" for i in range(1, 7) for k in ("CD", "PCT")
]


def q(m):
    x, y = to.transform(m["lon"], m["lat"])
    u = "https://openmaps.gov.bc.ca/geo/pub/ows?" + urllib.parse.urlencode(
        dict(
            service="WFS",
            version="2.0.0",
            request="GetFeature",
            typeNames="pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY",
            outputFormat="application/json",
            propertyName=",".join(P),
            count=3,
            CQL_FILTER=f"INTERSECTS(GEOMETRY,POINT({x:.1f} {y:.1f}))",
        )
    )
    for k in range(4):
        try:
            return (m["site"], [f["properties"] for f in json.load(urllib.request.urlopen(u, timeout=60))["features"]])
        except Exception as e:
            err = e
    return (m["site"], str(err))


with T(6) as e:
    R = dict(e.map(q, M))
json.dump(R, open("vri.json", "w"))
print(
    "ok",
    sum((isinstance(v, list) and len(v) == 1 for v in R.values())),
    "none",
    sum((v == [] for v in R.values())),
    "err",
    [v for v in R.values() if isinstance(v, str)][:3],
)
print(list(R.items())[0])
