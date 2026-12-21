"""Interpret CAD symbols once, before building either the drawing or the display.

All tolerances are metres. Each record points to the original evidence.
There is no access decision, direction of travel or graph edge here.
"""
from itertools import combinations
from math import dist, pi

import shapely as sh

from plan_doors import reviewed_openings
from plan_regions import drawing_regions


def shape(item):
    outer, *holes = item['ringsMetres']
    polygon = sh.Polygon(outer, holes)
    if not polygon.is_valid:
        raise ValueError('Check invalid source polygon.')
    return polygon


def paired_walls(floor):
    """A pair of repeated risers can look like a strip of wall, even with distinct handles."""
    runs = [(shape(s), s['medianSpacingMetres'], s['treads'][0]['pointsMetres']) for s in floor['stairs']]
    for item in floor['wallCandidates']:
        face = shape(item)
        a, b = item['axisMetres']
        for run, pitch, (c, d) in runs:
            cross = (a[0]-b[0])*(c[1]-d[1]) - (a[1]-b[1])*(c[0]-d[0])
            if (abs(cross) < .01*dist(a, b)*dist(c, d)
                    and min(abs(item['widthMetres'] - n*pitch) for n in (1, 2)) < .004
                    and face.intersection(run).area > .95*face.area):
                break
        else:
            yield face


def swing_candidates(floor):
    """Require a quarter circle with one finite radial leaf. A long wall is not a leaf."""
    lines = [item for item in floor['primitives'] if item['type'] == 'LINE']
    index = sh.STRtree([sh.LineString(item['pointsMetres']) for item in lines])

    def matching(a, b):
        for i in sorted(index.query(sh.Point(a), predicate='dwithin', distance=.003)):
            if index.geometries[i].distance(sh.Point(b)) <= .003:
                yield lines[i]

    for arc in floor['primitives']:
        if arc['id'] not in floor['unresolvedDoorArcHandles']:
            continue
        if abs(abs(arc['sweepRadians']) - pi / 2) > .01 or not .7 <= arc['radiusMetres'] <= 1.3:
            continue
        hinge = arc['centreMetres']
        ends = arc['pointsMetres'][::len(arc['pointsMetres']) - 1]
        candidates = []
        for tip, shut in (ends, ends[::-1]):
            for line in matching(hinge, tip):
                near, far = sorted(line['pointsMetres'], key=lambda p: dist(p, tip))
                if dist(near, tip) > .003 or dist(far, hinge) > .36:
                    continue
                # The open leaf may be drawn from the back of the jamb.
                # Retain this extension even if the swing itself disappears.
                delta = [(a-b)*.08/arc['radiusMetres'] for a, b in zip(hinge, tip)]
                jambs = [next(matching(p, [x+d for x, d in zip(p, delta)]), None) for p in [hinge, shut]]
                candidates.append(dict(arc=arc['id'], leaf=line['id'], hinge=hinge, shut=shut, tip=tip,
                                       stub=[far, hinge] if dist(far, hinge) > .003 else [],
                                       jambs=[j['id'] for j in jambs if j]))
        if len(candidates) == 1:
            yield candidates[0]


def read_symbols(floor):
    """Keep source-supported symbols, then look for single or mirrored double swings."""
    doors = [dict(method='supported', arcs=d['arcHandles'], leaves=d['leafHandles'],
                  jambs=d['supportingWallHandles'], stubs=[], span=d['closedLeafMetres'],
                  limits=d['thresholdSegmentsMetres']) for d in floor['doors']]
    pending = set(floor['unresolvedDoorArcHandles'])
    candidates = list(swing_candidates(floor))
    for a, b in combinations(candidates, 2):
        left, right = a['hinge'], b['hinge']
        if (a['arc'] not in pending or b['arc'] not in pending or a['leaf'] == b['leaf']
                or dist(a['shut'], b['shut']) > .006
                or abs(dist(left, right) - dist(a['tip'], b['tip'])) > .006
                or abs(dist(left, right) - 2*dist(left, a['shut'])) > .006):
            continue
        doors.append(dict(method='mirrored-leaves', arcs=[a['arc'], b['arc']], leaves=[a['leaf'], b['leaf']],
                          jambs=a['jambs'] + b['jambs'], stubs=[s for s in [a['stub'], b['stub']] if s],
                          span=[left, right], limits=[[left, right]]))
        pending.difference_update([a['arc'], b['arc']])
    for match in candidates:
        if match['arc'] in pending and len(match['jambs']) == 2:
            span = [match['hinge'], match['shut']]
            doors.append(dict(method='paired-jambs', arcs=[match['arc']], leaves=[match['leaf']],
                              jambs=match['jambs'], stubs=[match['stub']] if match['stub'] else [],
                              span=span, limits=[span]))
            pending.remove(match['arc'])
    # A full-width drawn wall across an apparent swing needs a decision.
    # Preserve the symbol rather than cutting an opening in the display.
    walls = sh.union_all(list(paired_walls(floor)))
    supported = []
    for door in doors:
        span = sh.LineString(door['span'])
        if span.intersection(walls).length > span.length * .5:
            pending.update(door['arcs'])
        else:
            supported.append(door)
    # The reviewed CAD exceptions retain the evidence and supersede only
    # the unresolved cases. Revisit the table if a detector improves.
    for door in reviewed_openings(floor):
        if any(set(d['arcs']) & set(door['arcs']) for d in supported):
            raise ValueError('Check the reviewed swing against updated recognition.')
        supported.append(door)
        pending.difference_update(door['arcs'])
    # The leaf beside 02-S101 also has a separate back face 50 mm away.
    if floor.get('id') == 'cad-02-0':
        leaf, = (d for d in supported if d['arcs'] == ['D05F2'])
        leaf['leaves'].append('D05F3')
    known = {h for d in supported for h in d['arcs']}
    pending.update(p['id'] for p in floor['primitives'] if p['type'] == 'ARC' and p['id'] not in known
                   and .65 <= abs(p['sweepRadians']) <= 1.58 and .7 <= p['radiusMetres'] <= 1.35)
    return supported, sorted(pending)


def wall_corners(floor, doors):
    """A tiny rectangle bounded by two wall ends and two drawn continuous faces."""
    walls = sh.union_all(list(paired_walls(floor)), grid_size=.001)
    avoid = sh.STRtree([sh.LineString(p['pointsMetres']) for p in floor['primitives'] if p['type'] == 'ARC']
                       + [shape(p) for p in floor['stairAreas']] + [sh.LineString(d['span']) for d in doors])
    lines = sh.union_all([sh.LineString(p['pointsMetres']) for p in floor['primitives'] if p['type'] == 'LINE'],
                         grid_size=.001)
    network = sh.union_all([walls.boundary, lines], grid_size=.001)
    for p in sh.polygonize(sh.get_parts(network)).geoms:
        x, y, u, v = p.bounds
        if not (.08 < u-x < .32 and .08 < v-y < .32 and p.area > .99*(u-x)*(v-y)):
            continue
        if walls.covers(p.representative_point()) or len(avoid.query(p, predicate='dwithin', distance=.025)):
            continue
        q = p.envelope.exterior.coords[:]
        edges = [sh.LineString([a, b]) for a, b in zip(q, q[1:])]
        ends = [e.intersection(walls.boundary).length > .95*e.length for e in edges]
        drawn = [e.intersection(lines).length > .95*e.length for e in edges]
        if any(ends[i-1] and ends[i] and drawn[(i+1) % 4] and drawn[(i+2) % 4] for i in range(4)):
            yield p.exterior.coords[:]


def interpret(floor):
    doors, review = read_symbols(floor)
    # Only use threshold lines to split drawing regions. Never add them to
    # the permanent walls. A door between unlabelled areas stays visible.
    regions, labelled, evidence = drawing_regions(floor, doors)
    for door in doors:
        a, b = door['span']
        x, y = [(u+v)/2 for u, v in zip(a, b)]
        dx, dy = [(u-v)*.4/dist(a, b) for u, v in zip(a, b)]
        sides = [next((i for i, p in enumerate(labelled) if p.contains(sh.Point(x+k*dy, y-k*dx))), None)
                 for k in (-1, 1)]
        door['betweenRooms'] = None not in sides and sides[0] != sides[1]
    return dict(doors=doors, review=review, regions=regions, regionEvidence=evidence,
                corners=list(wall_corners(floor, doors)))
