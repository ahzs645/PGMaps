"""Reviewed display boundaries in the six pinned drawings, in local metres.

These extra lines partition the colour fills only. They must never appear in
the physical drawing, the opening list or a routing graph. The handle and
measurement checks here supplement the archive pin in building_plans.
"""
from math import dist

import shapely as sh


def drawing_regions(floor, doors):
    key = floor.get('id')
    # A door panel drawn in the open position is not a notch in the floor.
    # Keep any portions of the same line that continue behind the jamb.
    leaves = {h for d in doors for h in d['leaves']}
    lines = {item['id']: sh.LineString(item['pointsMetres']) for item in floor['primitives']
             if item['type'] in ('LINE', 'LWPOLYLINE') and item['id'] not in leaves}
    limits = [sh.LineString(segment) for d in doors for segment in d['limits'] + d['stubs']]
    evidence, stairs = [], []

    def record(method, numbers, handles, segments):
        evidence.append(dict(method=method, rooms=numbers.split(), handles=handles, segments=segments))
        limits.extend(sh.LineString(s) for s in segments)

    def joins(method, numbers, pairs):
        # Keep the original endpoint and meet the finite opposite face.
        # A different distance, even on a still-present handle, needs review.
        segments, handles = [], []
        for handle, index, other, mm in pairs:
            a = lines[handle].coords[index]
            target = lines[other]
            b = target.interpolate(target.project(sh.Point(a))).coords[0]
            if abs(1000 * dist(a, b) - mm) > .01:
                raise ValueError(f'Review {handle} to {other} on {key}.')
            segments.append([a, b])
            handles.extend([handle, other])
        record(method, numbers, list(dict.fromkeys(handles)), segments)

    def thresholds(numbers, arcs):
        matches = [d for d in doors if set(d['arcs']).intersection(arcs)]
        handles = [h for d in matches for h in d['arcs']]
        if set(arcs).difference(handles):
            raise ValueError(f'Review door thresholds for {numbers}.')
        evidence.append(dict(method='door-threshold', rooms=numbers.split(),
                             handles=handles,
                             segments=[s for d in matches for s in d['limits']]))

    if key == 'cad-02-0':
        thresholds('02-002 02-001', ['D052B', 'DD702'])
        thresholds('02-008 02-009', ['D0602', 'D05F2'])
        thresholds('02-055 02-050', ['21D9BEC', '21D9BED'])
        # Both returns of the same projecting bay stop just shy of the jambs.
        joins('bay-returns', '02-001', [('CFF01', 1, 'CFEE7', 39.9), ('CFEFF', 0, 'D035B', 39.9)])
        # 02-010 runs off the sheet. The two parallel wall ends alone do
        # not establish where the corridor terminates.
    elif key == 'cad-02-1':
        thresholds('02-150 02-158A 02-158B 02-158C 02-158D 02-160 02-162 02-164', ['21DB4AC', '21DB4BB'])
        # The label is on the basin counter. Ignore only the three sides
        # of that fixture when tracing the washroom's enclosing wall faces.
        fixture = ['23255CC', '23255CB', '23255CD']
        for handle in fixture:
            del lines[handle]
        record('basin-outline', '02-107', fixture, [])
        # A tread is too small to be a room. The stair area in the extraction
        # explicitly owns this label and already contains the complete run.
        label, = [r for r in floor['rooms'] if r['number'] == '02-S103']
        run, = [s for s in floor['stairAreas'] if label['key'] in s['roomKeys']]
        outer, *holes = run['ringsMetres']
        stairs.append(sh.Polygon(outer, holes))
        record('stair-footprint', '02-S103', run['sourceHandles'], [])
    elif key == 'cad-12-1':
        # Opposed 122 mm jambs distinguish the stair corridor from the
        # garage. This open passage has no door swing. The exterior swing
        # on the other side of 12-102 remains a separate, real symbol.
        joins('open-passage', '12-102 12-100', [('A4791', i, 'A4792', 914.4) for i in (0, 1)])
    elif key == 'cad-19-0':
        # The pit's long drawn edge misses the collinear returns at each
        # end. The three rake labels still belong to one continuous bay.
        joins('pit-edge', '19-003 19-001A 19-001B 19-002',
              [('CE540', 0, 'CE565', 2.2), ('CE540', 1, 'CE566', .8)])
    elif key == 'cad-19-1':
        joins('glazing-ends', '19-204 19-211', [('CE5CF', 0, 'CE5AB', 3.38), ('CE5CF', 1, 'CE5D2', 3.38)])
        # Only the three posts terminating drawn partitions reach the
        # glazing for display. Leave all free-standing posts alone.
        joins('partition-posts', '19-204 19-205 19-208 19-211',
              [(h, i, 'CE5CF', 75) for h in ('D8CA8', 'D8CB4', 'D8C90') for i in (0, 1)])
        joins('frame-seams', '19-110', [('236DDA6', 1, '236EE5F', 2.1), ('236DDA3', 0, '236EE61', 1.11),
                                        ('236DDC9', 0, '236DDCD', 4.65)])

    network = sh.union_all([*lines.values(), *limits], grid_size=.003)
    regions, labelled = {}, []
    for p in [*sh.polygonize(sh.get_parts(network)).geoms, *stairs]:
        if p.area < .7:
            continue
        owners = [r for r in floor['rooms'] if p.contains(sh.Point(r['anchorMetres']))]
        if not owners:
            continue
        labelled.append(p)
        for r in owners:
            if r['key'] in regions:
                raise ValueError(f"Review duplicate drawing region for {r['number']}.")
            regions[r['key']] = dict(ringsMetres=[p.exterior.coords[:], *[h.coords[:] for h in p.interiors]],
                                     status='shared-drawing-region' if len(owners) > 1 else 'closed-drawing-region-needs-review')
            # These two original rings follow the open leaf, overlapping
            # the recovered 02-009 and 02-050 fills. Both sides of those
            # thresholds must use the same drawing network in the visitor.
            if key == 'cad-02-0' and r['number'] in ('02-008', '02-055'):
                regions[r['key']]['preferDisplay'] = True
    affected = {n for entry in evidence for n in entry['rooms']}
    missing = affected.difference(r['number'] for r in floor['rooms'] if r['key'] in regions)
    if missing:
        raise ValueError(f'Review incomplete drawing boundaries on {key}: {sorted(missing)}')
    return regions, labelled, evidence
