#!/usr/bin/env python3
"""Measure the published Schedule K fills against PGMaps, the City cadastre and the OCP."""
from collections import Counter, defaultdict
import json
from pathlib import Path
import sys

import numpy as np
import shapely

from audit_parcels import normalize_pid, polygons


def intersections(footprints, parts):
    tree = shapely.STRtree(parts)
    rows, ids = tree.query(footprints, predicate="intersects")
    areas = np.zeros(len(footprints))
    pieces = defaultdict(list)
    clips = shapely.intersection(footprints[rows], tree.geometries[ids])
    for row, clip in zip(rows, clips, strict=True):
        if clip.area > 0:
            pieces[row].append(clip)
    for row, shapes in pieces.items():
        areas[row] = shapely.union_all(shapes).area
    return areas


def audit(extract, assessment, cadastre, boundary, urban):
    source, _, schedule = polygons(extract)
    fills = np.array([g for p, g in zip(source, schedule, strict=True) if p['kind'] == 'eligible'])
    parts = shapely.get_parts(fills)
    coverage = np.array([g for p, g in zip(source, schedule, strict=True) if p['kind'] == 'neatline'])
    a, whole, base = polygons(assessment)
    c, _, city = polygons(cadastre)
    _, _, city_bounds = polygons(boundary)
    _, _, urban_bounds = polygons(urban)
    use = intersections(base, parts)
    sheet = intersections(base, coverage)
    statutory = intersections(base, shapely.get_parts(urban_bounds))
    available_city = intersections(base, shapely.get_parts(city_bounds)) > 0.01
    city_use = intersections(city, parts)
    city_sheet = intersections(city, coverage)
    city_by_pid = defaultdict(list)
    for i, row in enumerate(c):
        if pid := normalize_pid(row.get('ParcelID')):
            city_by_pid[pid].append(i)
    counts = Counter()
    city_comparisons = Counter()
    examples = {}
    review_ids = {'A0000MQVHB', 'J0000020CF', 'A0000MQX4C', 'D0000GLEQ0', 'D00011EVP9', 'A0000MR7Q1'}

    def grade(overlap, footprint_area):
        return 'material' if overlap > max(5, footprint_area * 0.01) else 'small' if overlap > 0.01 else 'none'

    unique = set()
    for i, (props, footprint) in enumerate(zip(a, base, strict=True)):
        if not available_city[i]:
            counts['outside_city'] += 1
            continue
        counts['measured_in_city'] += 1
        toler = max(5, footprint.area * 0.01)
        grade_a = grade(use[i], footprint.area)
        counts[grade_a] += 1
        if grade_a == 'material':
            unique.add(shapely.to_wkb(shapely.normalize(whole[i])))
        if sheet[i] <= 0.01:
            counts['outside_published_sheets'] += 1
        elif footprint.area - sheet[i] > toler:
            counts['partly_covered_by_published_sheets'] += 1
        if grade_a == 'material' and statutory[i] <= 0.01:
            counts['material_schedule_k_without_ocp_urban_overlap'] += 1
            examples.setdefault('schedule_k_without_urban', {}).setdefault(props['oid_evbc'], {'address': props['address'], 'overlap_m2': round(use[i], 2)}) if len(examples.get('schedule_k_without_urban', {})) < 5 else None
        pid = normalize_pid(props.get('pid'))
        found = city_by_pid.get(pid, [])
        if len(found) == 1:
            j = found[0]
            city_grade = grade(city_use[j], city[j].area)
            city_comparisons['same_pid_unique'] += 1
            city_comparisons[f'{grade_a}_assessment__{city_grade}_city'] += 1
            if (grade_a == 'material') != (city_grade == 'material') and len(examples.get('material_differs', {})) < 5:
                examples.setdefault('material_differs', {})[props['oid_evbc']] = {
                    'address': props['address'], 'assessment_k_m2': round(use[i], 2), 'city_k_m2': round(city_use[j], 2),
                }
        if props['oid_evbc'] in review_ids:
            examples[props['oid_evbc']] = {
                'address': props['address'], 'assessment_m2': round(footprint.area, 2), 'assessment_k_m2': round(use[i], 2),
                'assessment_sheet_m2': round(sheet[i], 2), 'ocp_urban_m2': round(statutory[i], 2),
                'city_k_m2': round(city_use[found[0]], 2) if len(found) == 1 else None,
                'city_sheet_m2': round(city_sheet[found[0]], 2) if len(found) == 1 else None,
            }
    return {
        'date': '2026-12-09', 'assessment_records': len(a), 'cadastre_features': len(c),
        'mapped_schedule_k_union_m2': round(shapely.union_all(parts).area, 2),
        'assessment_checks': dict(counts), 'unique_assessment_footprints_with_material_overlap': len(unique),
        'same_pid_comparisons': dict(city_comparisons), 'examples': examples,
    }


if __name__ == '__main__':
    if len(sys.argv) != 7:
        sys.exit('Usage: audit_schedule_k.py extract.geojson assessment.geojson cadastre.geojson city.geojson urban.geojson output.json')
    result = audit(*map(Path, sys.argv[1:6]))
    Path(sys.argv[6]).write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result, indent=2))
