"""Writes the synthetic FlatGeobuf fixtures for src/lib/forestry/seedTransfer/fgb.test.ts with GDAL,
an independent FlatGeobuf writer (Hilbert-sorted, packed R-tree index), so the reader is not tested
only against its own idea of the format.

    uv run --no-project --with fiona python scripts/forestry/seed-transfer/make-fgb-fixtures.py

The rows are made up. They copy the layout of the CBST Seedlot Selection Tool's published tables
(points at x = 10 x the variant's place in its list, string attributes) and of its BEC variant map
(EPSG:4326 polygons with `map_label`), never their values.
"""

from pathlib import Path

import fiona
from fiona.crs import CRS

OUT = Path(__file__).resolve().parents[3] / "src/lib/forestry/seedTransfer/fixtures"
OUT.mkdir(parents=True, exist_ok=True)

VARIANTS = ["AAAa", "BBBb", "CCCc"]
SEEDS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12", "S13"]

table_schema = {
    "geometry": "Point",
    "properties": {
        "BECvar_site": "str",
        "BECvar_seed": "str",
        "HTp_pred": "str",
        "Sp_suit_site": "str",
        "Seedlot": "str",
        "Rank": "int",
        "Score": "float",
    },
}
table = OUT / "cbst-table.fgb"
table.unlink(missing_ok=True)
with fiona.open(table, "w", driver="FlatGeobuf", schema=table_schema, SPATIAL_INDEX="YES") as sink:
    for v, site in enumerate(VARIANTS):
        for s, seed in enumerate(SEEDS):
            sink.write(
                {
                    "geometry": {"type": "Point", "coordinates": (v * 10.0, 0.0)},
                    "properties": {
                        "BECvar_site": site,
                        "BECvar_seed": seed,
                        "HTp_pred": f"{0.9 + s * 0.01:.4f}",
                        "Sp_suit_site": "1" if s % 3 else "0",
                        "Seedlot": "" if s % 4 == 0 else str(1000 * (v + 1) + s),
                        "Rank": s,
                        "Score": s / 4,
                    },
                }
            )

poly_schema = {"geometry": "Unknown", "properties": {"map_label": "str"}}
polys = OUT / "bec-polygons.fgb"
polys.unlink(missing_ok=True)
with fiona.open(
    polys, "w", driver="FlatGeobuf", schema=poly_schema, crs=CRS.from_epsg(4326), SPATIAL_INDEX="YES"
) as sink:
    # A square with a square hole.
    sink.write(
        {
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [(-123, 54), (-122, 54), (-122, 55), (-123, 55), (-123, 54)],
                    [(-122.6, 54.4), (-122.4, 54.4), (-122.4, 54.6), (-122.6, 54.6), (-122.6, 54.4)],
                ],
            },
            "properties": {"map_label": "SBSmh"},
        }
    )
    # Fills the hole, and has a second part farther east.
    sink.write(
        {
            "geometry": {
                "type": "MultiPolygon",
                "coordinates": [
                    [[(-122.6, 54.4), (-122.4, 54.4), (-122.4, 54.6), (-122.6, 54.6), (-122.6, 54.4)]],
                    [[(-120, 54), (-119, 54), (-119, 55), (-120, 55), (-120, 54)]],
                ],
            },
            "properties": {"map_label": "SBSdw3"},
        }
    )
    sink.write(
        {
            "geometry": {"type": "Polygon", "coordinates": [[(-125, 50), (-124, 50), (-124, 51), (-125, 50)]]},
            "properties": {"map_label": "CWHxm1"},
        }
    )

for path in (table, polys):
    print(path.name, path.stat().st_size, "bytes")
