#!/usr/bin/env python3
"""Compare the Schedule J vectors and Appendix A trace with City and assessment data."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import shapely

from audit_parcels import normalize_pid, polygons
from audit_schedule_k import intersections

MIN_AREA = 0.01


def area(shape):
    return round(shape.area, 2)


def audit(args):
    assessment, original, footprints = polygons(args.assessment)
    cadastre, _, city = polygons(args.cadastre)
    _, _, map_tiers = polygons(args.schedule_j)
    _, _, ocp = polygons(args.ocp_toa)
    _, _, appendix = polygons(args.bia_appendix)
    _, _, bia_city = polygons(args.bia_city)
    properties, _, schedule_k = polygons(args.schedule_k)

    j_outer = shapely.union_all(map_tiers)
    ocp_toa = shapely.union_all(ocp)
    k_fills = shapely.union_all([g for prop, g in zip(properties, schedule_k, strict=True) if prop["kind"] == "eligible"])
    tier_rows = []
    for metres, tier in ((200, map_tiers[0]), (400, j_outer)):
        overlaps = intersections(footprints, np.array([tier]))
        city_overlap = intersections(city, np.array([tier]))
        indices = np.flatnonzero(overlaps > MIN_AREA)
        tier_rows.append({
            "tier_m": metres, "area_m2": area(tier),
            "assessment_records": len(indices),
            "distinct_assessment_footprints": len(set(shapely.to_wkb(shapely.normalize(original[indices])))),
            "assessment_ids": [assessment[i]["oid_evbc"] for i in indices],
            "city_pids": [cadastre[i]["ParcelID"] for i in np.flatnonzero(city_overlap > MIN_AREA)],
            "schedule_k_fill_m2": area(tier.intersection(k_fills)),
        })

    legal_bia = shapely.union_all(appendix)
    operational = shapely.union_all(bia_city)
    margin = json.loads(args.bia_appendix.read_text())["features"][0]["properties"]["margin_m"]
    added = legal_bia.buffer(-margin).difference(operational)
    removed = operational.difference(legal_bia.buffer(margin))
    # Match the app's 5 m² or 1% review threshold for the selected footprint.
    add_areas = intersections(footprints, shapely.get_parts(added))
    remove_areas = intersections(footprints, shapely.get_parts(removed))
    flags = []
    for i, (added_m2, removed_m2, geom) in enumerate(zip(add_areas, remove_areas, footprints, strict=True)):
        if max(added_m2, removed_m2) > max(5, geom.area * 0.01):
            attrs = assessment[i]
            flags.append({
                "id": attrs["oid_evbc"], "address": attrs.get("address"), "pid": normalize_pid(attrs.get("pid")),
                "appendix_only_m2": round(added_m2, 2), "operational_only_m2": round(removed_m2, 2),
            })
    return {
        "analysis_crs": "EPSG:3005", "minimum_overlap_m2": MIN_AREA,
        "input_sha256": {
            key: sha256(path.read_bytes()).hexdigest()
            for key, path in vars(args).items() if key != "output"
        },
        "schedule_j": {
            "tiers": tier_rows, "shared_with_ocp_toa_m2": area(j_outer.intersection(ocp_toa)),
            "schedule_j_only_m2": area(j_outer.difference(ocp_toa)), "ocp_only_m2": area(ocp_toa.difference(j_outer)),
        },
        "appendix_a": {
            "review_margin_m": margin, "appendix_a_m2": area(legal_bia), "city_gis_m2": area(operational),
            "shared_m2": area(legal_bia.intersection(operational)),
            "appendix_a_only_m2": area(legal_bia.difference(operational)),
            "city_gis_only_m2": area(operational.difference(legal_bia)),
            "appendix_a_only_beyond_margin_m2": area(added), "city_gis_only_beyond_margin_m2": area(removed),
            "assessment_record_flags": flags,
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("assessment", "cadastre", "schedule_j", "ocp_toa", "bia_appendix", "bia_city", "schedule_k", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    report = audit(args)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"schedule_j": report["schedule_j"], "appendix_a": report["appendix_a"]}, indent=2))
