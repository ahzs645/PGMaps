"""Rebuild road and productive units independently with PROJ and Shapely 2 / GEOS."""
import collections
import gzip
import json
import sys
from pyproj import Transformer
from shapely.geometry import shape
from shapely import transform, unary_union

project = Transformer.from_crs(4326, 3005, always_xy=True).transform
source = collections.defaultdict(list)
with gzip.open(sys.argv[1]) as stream:
    for feature in json.load(stream)["features"]:
        props = feature["properties"]
        if props["role"] in ("block", "built_road"):
            geometry = transform(shape(feature["geometry"]), project, interleaved=False)
            source[props["pair"]].append((props["role"], geometry))
with open(sys.argv[2]) as stream:
    results = [json.loads(line) for line in stream]
observed = {(row["pair"], row.get("distance")): row for row in results}
assert len(observed) == len(results)
errors, invalid, misses, merged_errors = [], [], [], []
by_road, multipart = 0, 0
for pair, records in source.items():
    block, = (g for role, g in records if role == "block")
    if not block.is_valid:
        assert observed.pop((pair, None))["invalid"]
        invalid.append(pair)
        continue
    edit = observed.pop((pair, None))
    assert edit["edit"] and edit["pieces"] > edit["parts"]
    parts = len(block.geoms) if block.geom_type == "MultiPolygon" else 1
    assert edit["parts"] == parts
    by_road += int(edit["byRoad"])
    multipart += int(parts > 1)
    merged = shape(edit["merged"])
    assert merged.is_valid
    merged_errors.append(merged.symmetric_difference(block).area)
    assert merged_errors[-1] < 0.1, (pair, merged_errors[-1])
    roads = [g for role, g in records if role == "built_road"]
    for distance in (10, 25):
        result = observed.pop((pair, distance))
        corridor = unary_union([road.buffer(distance, quad_segs=8) for road in roads])
        expected = {"NPPERMACC": block.intersection(corridor), "PROD": block.difference(corridor)}
        if expected["NPPERMACC"].area == 0:
            assert result["miss"]
            misses.append((pair, distance))
            continue
        units = result["units"]
        assert len(units) == len(expected) and {u["code"] for u in units} == expected.keys()
        for unit in units:
            actual = shape(unit["geometry"])
            assert actual.is_valid and not actual.is_empty, pair
            reference = expected[unit["code"]]
            discrepancy = reference.symmetric_difference(actual).area
            errors.append((discrepancy, abs(actual.area - reference.area)))
            assert discrepancy < 0.1, (pair, distance, discrepancy)
assert len(source) == 347 and not observed
print(json.dumps({"pairs": len(source), "misses": misses, "invalid": invalid, "units": len(errors),
                  "splits_merged": len(merged_errors), "road_splits": by_road, "multipart": multipart,
                  "max_merge_difference_m2": max(merged_errors),
                  "max_symmetric_difference_m2": max(s for s, _ in errors),
                  "max_area_error_m2": max(a for _, a in errors)}, indent=2))
