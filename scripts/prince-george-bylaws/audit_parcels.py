#!/usr/bin/env python3
"""Compare the PGMaps parcel snapshot with City cadastre and Schedule A polygons."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

import numpy as np
from pyproj import Transformer
import shapely
from shapely.geometry import shape

PROJECTION = Transformer.from_crs(4326, 3005, always_xy=True)
EXAMPLES = {"A0000MQX4C", "A0000MR4FE", "D0000GLEQ0", "A0000MR221", "J0000020CF"}


def polygons(file):
    legal = json.loads(file.read_bytes())["features"]
    attrs = [feature["properties"] for feature in legal]
    geographic = np.array([shape(feature["geometry"]) for feature in legal if feature["geometry"]])
    if len(attrs) != len(geographic):
        raise ValueError(f"{file} contains missing geometry")
    geometries = shapely.transform(geographic, PROJECTION.transform, interleaved=False)
    return attrs, geographic, shapely.make_valid(geometries)


def normalize_pid(raw):
    if isinstance(raw, str):
        pid = raw.strip().replace("-", "")
        if re.fullmatch(r"\d{9}", pid):
            return pid
    return None


def overlap_by_zone(footprint, zone_tree, zone_shapes, labels):
    grouped = defaultdict(list)
    for index in zone_tree.query(footprint, predicate="intersects"):
        label = labels[index]["ZONECODE"]
        if label:
            piece = footprint.intersection(zone_shapes[index])
            if piece.area > 0.01:
                grouped[label].append(piece)
    return grouped


def audit(assessment, cadastre, zoning, city):
    assess, geographic, parcels = polygons(assessment)
    cadastral, _, cadastre_shapes = polygons(cadastre)
    zones, _, zone_shapes = polygons(zoning)
    _, _, city_shapes = polygons(city)
    city_geometry = shapely.union_all(city_shapes)
    print(f"Projected {len(assess):,} assessment and {len(cadastral):,} cadastral rows", flush=True)
    areas = shapely.area(parcels)
    tolerances = np.maximum(5, areas * 0.01)
    city_area = shapely.area(shapely.intersection(city_geometry, parcels))
    zone_tree = shapely.STRtree(zone_shapes)
    matches = zone_tree.query(parcels, predicate="intersects")
    grouped_overlaps = defaultdict(lambda: defaultdict(list))
    for n, (parcel_index, zone_index) in enumerate(zip(*matches, strict=True), 1):
        label = zones[zone_index]["ZONECODE"]
        if label:
            piece = shapely.intersection(parcels[parcel_index], zone_shapes[zone_index])
            if piece.area > 0.01:
                grouped_overlaps[parcel_index][label].append(piece)
        if n % 25000 == 0:
            print(f"Checked {n:,}/{matches.shape[1]:,} potential parcel-zone intersections", flush=True)
    by_pid = defaultdict(list)
    for index, props in enumerate(cadastral):
        if pid := normalize_pid(props.get("ParcelID")):
            by_pid[pid].append(index)

    counters = Counter()
    examples = {}
    footprints = Counter(shapely.to_wkb(shapely.normalize(geographic)))
    city_by_pid = {}
    centroid_offsets = []
    for index, (attrs, parcel, area, tolerance) in enumerate(zip(assess, parcels, areas, tolerances, strict=True)):
        known = grouped_overlaps[index]
        coverage = {key: shapely.union_all(parts).area for key, parts in known.items()}
        material = {key for key, amount in coverage.items() if amount > tolerance}
        area_difference = None
        city_zones = set()
        city_material = set()
        footprint_classes = []
        if city_area[index] <= 0.01:
            counters["outside_city"] += 1
            footprint_classes.append("outside_city")
        elif area - city_area[index] > tolerance:
            counters["partly_outside_city"] += 1
            footprint_classes.append("partly_outside_city")
        if len(material) > 1:
            counters["multiple_material_zone_codes"] += 1
            footprint_classes.append("multiple_material_zone_codes")
        if area - shapely.union_all([g for group in known.values() for g in group]).area > tolerance and city_area[index] > tolerance:
            counters["inside_city_zoning_gap"] += 1
            footprint_classes.append("inside_city_zoning_gap")

        pid = normalize_pid(attrs.get("pid"))
        if not pid:
            counters["no_usable_pid"] += 1
        elif not by_pid[pid]:
            counters["pid_not_found_in_city"] += 1
        else:
            counters["matched_pid"] += 1
            rows = by_pid[pid]
            if pid not in city_by_pid:
                footprint = shapely.union_all(cadastre_shapes[rows])
                city_threshold = max(5, footprint.area * 0.01)
                coverage_by_zone = overlap_by_zone(footprint, zone_tree, zone_shapes, zones)
                city_material = {
                    code for code, pieces in coverage_by_zone.items()
                    if shapely.union_all(pieces).area > city_threshold
                }
                city_by_pid[pid] = (footprint, city_material)
            footprint, city_material = city_by_pid[pid]
            area_difference = shapely.symmetric_difference(parcel, footprint).area
            centroid_offsets.append((
                footprint.centroid.x - parcel.centroid.x,
                footprint.centroid.y - parcel.centroid.y,
            ))
            if area_difference > tolerance:
                counters["pid_geometry_difference"] += 1
                footprint_classes.append("pid_geometry_difference")
            city_zones = {
                key.strip() for n in rows for key in (cadastral[n].get("Zoning") or "").split(";") if key.strip()
            }
            if city_zones and material:
                counters["compared_cadastre_labels_to_assessment"] += 1
                if {s.upper() for s in material} != {s.upper() for s in city_zones}:
                    counters["cadastre_label_vs_assessment_zone_difference"] += 1
            if city_material and material:
                counters["compared_schedule_a_by_footprint"] += 1
                if {s.upper() for s in material} != {s.upper() for s in city_material}:
                    counters["schedule_a_zone_difference_by_footprint"] += 1
                    footprint_classes.append("schedule_a_zone_difference_by_footprint")
            if city_zones and city_material:
                counters["compared_zone_labels_on_same_city_footprint"] += 1
                if {s.upper() for s in city_material} != {s.upper() for s in city_zones}:
                    counters["zone_label_difference_on_same_city_footprint"] += 1
                    footprint_classes.append("zone_label_difference_on_same_city_footprint")

        identifier = attrs["oid_evbc"]
        if identifier in EXAMPLES:
            examples[identifier] = {
                "city_cadastre_zoning": sorted(city_zones), "material_schedule_a_codes": sorted(material),
                "city_footprint_material_schedule_a_codes": sorted(city_material),
                "assessment_area_m2": round(area, 3),
                "schedule_a_overlap_by_code_m2": {key: round(n, 3) for key, n in sorted(coverage.items())},
                "city_cadastre_symmetric_difference_m2": None if area_difference is None else round(area_difference, 3),
                "flags": footprint_classes,
            }
    return {
        "input_snapshots": {f.name: sha256(f.read_bytes()).hexdigest() for f in (assessment, cadastre, zoning, city)},
        "assessment_records": len(assess),
        "city_parcel_features": len(cadastral),
        "unique_assessment_footprints": len(footprints),
        "assessment_records_with_shared_footprint": sum(count for count in footprints.values() if count > 1),
        "median_city_minus_assessment_centroid_m_east_north": np.median(centroid_offsets, axis=0).round(3).tolist(),
        "area_review_threshold": "Greater of 5 m² or 1% of the assessment footprint, EPSG:3005",
        "counts": dict(counters),
        "example_records": examples,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("assessment", "cadastre", "zoning", "city", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    results = audit(args.assessment, args.cadastre, args.zoning, args.city)
    args.output.write_text(json.dumps(results, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(results["counts"], indent=2))


if __name__ == "__main__":
    main()
