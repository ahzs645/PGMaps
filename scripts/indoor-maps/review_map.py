"""Build a local, source-bound map of indoor decisions. No visitor data is changed.

All preview coordinates below are metres, with drawing Y flipped once for SVG.
The two mixed-level layouts are deliberately kept intact in their sheet axes.
"""
import argparse
from collections import Counter, defaultdict
import gzip
import json
from math import cos, sin, tau
from pathlib import Path
import subprocess
import tempfile

import numpy as np
import shapely as sh

from building_plans import DISPLAY, GEOMETRY, PRIVATE, SOURCE, serialize
from floor_patches import payload
from floor_tiles import PAGE, decode, digest, public_tiles
from room_master import read_master


def xy(point):
    return [round(float(v), 3) for v in point]


def cad(point):
    return xy((point[0], -point[1]))


def path(points, closed=False):
    return 'M' + ' '.join(f'{x:g},{z:g}' for x, z in points) + ('Z' if closed else '')


def rings(outline, scale=1000):
    return ''.join(path(np.reshape(r, (-1, 2)) / scale, True) for r in outline)


def as_polygon(loops):
    outer, *holes = [np.reshape(r, (-1, 2)) for r in loops]
    return sh.Polygon(outer, holes)


def centres(sheet, marks):
    return dict(title=sheet, labels=marks, lines='', fills={}, original='', items=[])


def place(view, code, kind, status, name, point, note, *, span=14, outline='', use='', **extra):
    view['items'].append(dict(id=code, kind=kind, status=status, name=name, at=xy(point),
                              note=note, span=span, outline=outline, use=use, **extra))


def sheet_line(entity):
    kind = entity['entity']
    if kind == 'LINE':
        return [entity['start'][:2], entity['end'][:2]]
    if kind in ('TRACE', 'SOLID'):
        return [entity['corner'+n] for n in '12431']
    if kind not in ('ARC', 'CIRCLE'):
        raise ValueError(f'Check new mixed-panel entity {kind}.')
    a = entity.get('start_angle', 0)
    end = entity.get('end_angle', tau)
    if end <= a:
        end += tau
    x, y = entity['center'][:2]
    radius = entity['radius']
    # Curves use the entity's object coordinates. A downward normal
    # reverses the entire X axis (including the centre), not just the sweep.
    normal = tuple(entity.get('extrusion', (0, 0, 1)))
    if normal not in ((0, 0, 1), (0, 0, -1)):
        raise ValueError('Mixed sheet has a tilted curve.')
    return [[normal[2]*(x + radius*cos(t)), y + radius*sin(t)] for t in np.linspace(a, end, 32)]


# Each heading is tied to the pinned model-space TEXT or MTEXT. Agora's
# title block explicitly calls the sub-utilidor drawing the basement.
PANEL_TITLES = {
    '07': [('B', 'CECC5', 'AGORA - SUB UTILIDOR TO LIBRARY'), ('2', 'B6D25', r'AGORA\PLEVEL 2')],
    '10': [('2', 'E1A247', 'LEVEL 2'), ('3', 'E1A244', 'LEVEL 3')],
}


def drawing_panels(panel, entities):
    """Match each title to one connected plan. Work in source millimetres."""
    code = panel['buildingCode']
    titles = PANEL_TITLES[code]
    if code == '07' and entities['11B006A']['text'] != 'AGORA 2nd FLOOR & BASEMENT':
        raise ValueError('Review the Agora title block.')
    anchors = []
    for _, handle, text in titles:
        title = entities[handle]
        if title.get('text', title.get('text_value')) != text:
            raise ValueError(f'Check the drawing title at {handle}.')
        anchors.append(sh.Point(title['ins_pt'][:2]))

    # Expand only to classify nearby strokes. The original lines, including
    # all openings, are used for display. Ignore small detached symbols when
    # determining the two major components, then restore them to their plan.
    lines = [sh.LineString(sheet_line(entities[h])) for h in panel['sourceHandles']]
    parts = sh.get_parts(sh.union_all(sh.buffer(lines, 450, quad_segs=1)))
    areas = [sh.Polygon(p.exterior) for p in parts if p.area > 15_000_000]
    if len(areas) != 2:
        raise ValueError(f'Check mixed drawing components for {code}.')
    # Independent nearest-title matching puts BOTH Agora headings next to
    # the utilidor. Compare the two one-to-one assignments instead.
    direct, reverse = (sum(p.distance(a) for p, a in zip(order, anchors)) for order in (areas, areas[::-1]))
    if abs(direct-reverse) < 1000:
        raise ValueError(f'Ambiguous drawing headings for {code}.')
    if reverse < direct:
        areas.reverse()
    rooms, strokes = [[], []], [[], []]
    for room in panel['rooms']:
        owners = [i for i, a in enumerate(areas) if a.covers(sh.Point(room['anchor']))]
        if len(owners) != 1:
            raise ValueError(f"Check panel for {room['number']}.")
        rooms[owners[0]].append(room)
    sh.prepare(areas)
    covered = np.array([sh.covers(a, lines) for a in areas])
    for i, line in enumerate(lines):
        if covered[:, i].sum() == 1:
            owner = int(covered[1, i])
        else:
            left, right = (a.distance(line) for a in areas)
            if min(left, right) > 2000 or abs(left-right) < 100:
                raise ValueError(f'Check detached mark in {code}.')
            owner = int(right < left)
        strokes[owner].append(line.coords[:])
    for (level, _, _), group, drawing in zip(titles, rooms, strokes):
        if not group:
            raise ValueError(f'Unlabelled panel in {code}.')
        yield level, group, drawing


def mixed_sheets(panels, folder):
    source = next(p for p in folder.rglob('*') if p.is_file() and p.suffix.lower() == '.dwg'
                  and digest(p.read_bytes()) == SOURCE)
    with tempfile.TemporaryDirectory() as tmp:
        cache = Path(tmp)/'source.json'
        subprocess.run(['dwgread', '-O', 'minJSON', '-o', str(cache), str(source.resolve())], check=True)
        entities = {format(e['handle'][-1], 'X'): e for e in json.loads(cache.read_bytes())['OBJECTS']
                    if 'entity' in e and e.get('handle')}
    for panel in panels:
        x0, _, _, y0 = panel['boundsDrawing']

        def local(pt):
            return xy(((pt[0]-x0)/1000, (y0-pt[1])/1000))

        code = panel['buildingCode']
        name = '07 Agora' if code == '07' else '10 Teaching and Learning Atrium'
        for level, group, drawing in drawing_panels(panel, entities):
            label = 'Basement' if level == 'B' else 'Level ' + level
            view = centres(name + ' · ' + label, [[r['number'], *local(r['anchor'])] for r in group])
            view['lines'] = ''.join(path(map(local, points)) for points in drawing)
            yield dict(buildingCode=code, level=level, label=label, rooms=group), view


def map_features(view, floor):
    def polygons(values):
        coords = np.asarray(values).reshape(-1, 3, 3)
        top = coords[np.ptp(coords[:, :, 1], axis=1) == 0]
        return ''.join(path(t[:, [0, 2]], True) for t in top)

    # Public triangles have a constant top height. Group by use to avoid
    # drawing internal triangulation lines as physical walls.
    paint = defaultdict(str)
    for region in floor['regions']:
        paint['shared' if region['shared'] else 'room'] += polygons(region['positions'])
    paint['stairs'] = polygons(floor['stairs'])
    paint['wall'] = polygons(floor['walls'])
    view['fills'] = paint
    view['lines'] = ''.join(path(edge[:, [0, 2]]) for edge in np.reshape(floor['strokes'], (-1, 2, 3)))
    view['treads'] = ''.join(path(edge[:, [0, 2]]) for edge in np.reshape(floor['treads'], (-1, 2, 3)))
    view['doors'] = ''.join(path(np.reshape(d['span'], (2, 2))) for d in floor['openings'])


def new_plans(view, source, floor, previous, features):
    view['original'] = view['lines']
    map_features(view, floor)
    prior = {item['arc'] for item in previous['review']}
    for door in features['doors']:
        if not prior.intersection(door['arcs']):
            continue
        middle = np.mean(door['span'], axis=0)
        near = min(source['rooms'], key=lambda r: np.linalg.norm(middle-r['anchorMetres']))
        confirmed = door['method'] == 'confirmed-swing'
        title = '12-102 · Confirmed door' if confirmed else near['number'] + ' · ' + (
            'Double door' if len(door['arcs']) == 2 else 'Door')
        note = ('The swing and both jambs agree with your confirmation. The opening cuts through the drawn wall.'
                if confirmed else 'The swing and frame locate this opening. The simplified map keeps the threshold.')
        place(view, 'door-' + door['arcs'][0], 'door', 'fixed', title, cad(middle), note, span=6,
              outline=path(map(cad, door['span'])))
    arcs = {p['id']:p for p in source['primitives'] if p['type'] == 'ARC'}
    for handle in features['review']:
        place(view, 'arc-'+handle, 'door', 'review', 'Unresolved swing', cad(arcs[handle]['centreMetres']),
              'The arc alone does not confirm an opening.', span=6)
    evidence = defaultdict(list)
    for record in features.get('regionEvidence', []):
        for number in record['rooms']:
            evidence[number].append(record)
    current = {r['number']:r for r in floor['rooms']}
    for key in sorted(set(previous['boundaries']) | {n for n, r in current.items() if r['boundary'] != 'single'}):
        r = current[key]
        records = evidence[key]
        outline = ''.join(path(map(cad, seg)) for rec in records for seg in rec['segments'])
        if r['boundary'] == 'single':
            direct = {'door-threshold', 'basin-outline', 'stair-footprint'}
            status = 'assumed' if any(rec['method'] not in direct for rec in records) else 'fixed'
            note = ('The display separates this area along the highlighted drawing evidence. No physical wall was added.'
                    if outline else 'A bounded drawing area was recovered around this label.')
        elif r['boundary'] == 'point':
            status, note = 'review', 'The drawing ends or opens here. Keep a point unless a closing boundary is known.'
        else:
            status, note = 'review', 'Several labels share this area. Keep it open unless a partition is missing.'
        place(view, 'area-'+key, 'boundary', status, key, r['at'], note, outline=outline, use=r['name'],
              boundary=r['boundary'], span=32 if r['boundary'] == 'point' else 14)


# These five labels identify a single display area named by use in the
# Sport Centre brochure. Numeric conflicts and multiple owners stay open.
FACILITY_LABELS = {'14-226': '14-STUDIO', '14-264': '14-CIRCUIT', '14-266': '14-WEIGHTS',
                   '14-276': '14-WC-WEST', '14-278': '14-WC-EAST'}


def drawing_area(region, anchor):
    """Snap a complete face, including holes. Rounding each vertex folded a return at 09-118."""
    outer, *holes = region['ringsMetres']
    raw = sh.Polygon(outer, holes)
    snapped = sh.set_precision(sh.transform(raw, lambda coords: coords * [1, -1]), .001)
    if (snapped.geom_type != 'Polygon' or not snapped.contains(sh.Point(cad(anchor)))
            or len(snapped.interiors) != len(holes) or abs(snapped.area - raw.area) > .001 * raw.length):
        raise ValueError('Check the room label and holes after drawing precision changes.')
    return snapped


def area_path(polygon):
    return ''.join(path(ring.coords, True) for ring in sh.get_rings(polygon))


def facility_matches(floor, plan, cells, conflicts=None):
    """Check all paired wall vertices in both directions against the decimetre export."""
    actual = np.reshape(plan['walls'], (-1, 2))/10
    drawing = np.array([cad(p) for w in floor['wallCandidates'] for r in w['ringsMetres'] for p in r])
    if actual.shape != drawing.shape:
        raise ValueError('Recheck facility plan pairing.')
    shift = actual.mean(0) - drawing.mean(0)
    if sh.hausdorff_distance(sh.MultiPoint(actual), sh.MultiPoint(drawing+shift)) > .075:
        raise ValueError('Unregistered facility walls.')
    pts = [(r['number'], sh.Point(cad(r['anchorMetres']) + shift)) for r in floor['rooms']]
    hits = defaultdict(list)
    for cell in cells['cells']:
        outer, *holes = [np.reshape(r, (-1, 2))/1000 for r in cell['rings']]
        polygon = sh.Polygon(outer, holes)
        owners = [(n, p) for n, p in pts if polygon.contains(p)]
        for number, point in owners:
            hits[number].append((cell, len(owners), polygon.boundary.distance(point)))
    for number, matches in hits.items():
        if len(matches) != 1:
            continue
        cell, count, margin = matches[0]
        if count != 1 or margin <= .1 or cell['use'] == 'walkway':
            continue
        if cell.get('number') == number or cell.get('number') == FACILITY_LABELS.get(number):
            outer, *holes = [np.reshape(r, (-1, 2))/1000-shift for r in cell['rings']]
            face = sh.Polygon(outer, holes)
            # Keep the private outlines registered to the precise corridor
            # faces, including the door returns rounded on the visitor grid.
            if number in ('11-107', '11-118'):
                room, = [r for r in floor['rooms'] if r['number'] == number]
                region, = [r for r in floor['regions'] if r['roomKey'] == room['key']]
                source = drawing_area(region, room['anchorMetres'])
                if source.intersection(face).area < .95 * source.union(face).area:
                    raise ValueError(f'Recheck the facility match for {number}.')
                face = source
            yield number, area_path(face)
        elif conflicts is not None and cell.get('number'):
            conflicts[number] = cell['number']


def drawing_references(master, annotations):
    """Join tagged source records by handle before comparing the registered numbers."""
    refs = defaultdict(list)
    for record in master['records']:
        dwg = annotations.get(record['key'], {}).get('dwg') or {}
        if dwg.get('sha256') == SOURCE and dwg.get('entityHandle') and dwg.get('tag') == 'ROOMNUM':
            refs[dwg['entityHandle']].append((dwg, record))
    return refs


def reference_match(room, refs):
    src, number = room['source'], room['number']
    matches = [record for dwg, record in refs.get(src['handle'], [])
               if dwg['sectionId'] == src['sheet'] and dwg['rawText'] == number
               and np.linalg.norm(np.asarray(dwg['anchorDwg']) - src['anchorDrawing']) < .001]
    if len(matches) != 1:
        return None
    record, = matches
    target = record['number']
    if target == number:
        return 'matched', 'This number repeats. The original sheet, label and drawing position identify one registered record.'
    if (number, target) in {('05-166A', '05-166'), ('09-292-2', '09-292')}:
        return 'matched', f"The original label belongs to the combined record {target} · {record['name']}."
    # In particular FF846 reads 10-1042 Admin on the sheet, while its
    # registered record says 10-1046 Kitchen. Keep both for human review.
    return 'review', f"The original {number} · {room['name']} tag links to {target} · {record['name']}. Confirm the current room."


# Additional private proposals checked against the pinned drawing on 1, 2,
# 3 and 5 mm grids. No stair labels, uncertain door swings or shared cells.
REVIEW_OUTLINES = {
    'cad-04-5': {'04-503'},
    'cad-05-0': {'05-002', '05-006', '05-007', '05-010', '05-013', '05-014'},
    'cad-06-1': {'06-109'},
    'cad-09-1': {'09-106', '09-114', '09-133', '09-134', '09-136', '09-137', '09-139', '09-140',
                 '09-141', '09-142', '09-144', '09-146'},
    'cad-10-5': {'10-5000'},
    'cad-11-1': {'11-101'},
    'cad-14-1': {'14-218'},
}


def outline_proposals(floor):
    from plan_regions import drawing_regions
    from plan_symbols import read_symbols, shape

    candidates = REVIEW_OUTLINES.get(floor['id'])
    if not candidates:
        return
    doors, pending = read_symbols(floor)
    areas, _, _ = drawing_regions(floor, doors)
    limits = [sh.LineString(pair) for door in doors for pair in door['limits']]
    avoid = sh.STRtree([shape(s) for s in floor['stairAreas']] +
                       [sh.LineString(p['pointsMetres']) for p in floor['primitives'] if p['id'] in pending])
    for room in floor['rooms']:
        if room['number'] not in candidates:
            continue
        region = areas.get(room['key'])
        if not region or region['status'] != 'closed-drawing-region-needs-review':
            continue
        area = shape(region)
        if (area.boundary.distance(sh.Point(room['anchorMetres'])) < .2
                or len(avoid.query(area, predicate='intersects'))):
            continue
        edge = area.boundary.buffer(.005)
        if any(edge.intersection(line).length >= .7 * line.length for line in limits):
            yield room['number'], ''.join(path(map(cad, ring), True) for ring in region['ringsMetres'])


def cad_views(analysis, folder, report, previous, master, annotations=None):
    raw = (PRIVATE/f'geometry-{GEOMETRY}.json').read_bytes()
    if digest(raw) != GEOMETRY:
        raise ValueError('Changed source geometry.')
    geometry = json.loads(raw)
    intake = (analysis/'intake.json').read_bytes()
    if digest(intake) != geometry['intakeFileSha256']:
        raise ValueError('Changed drawing intake.')
    panels = json.loads(intake)['pendingPanels']
    saved = json.loads((PRIVATE/'building-features.json').read_bytes())
    if saved['geometry'] != GEOMETRY:
        raise ValueError('Stale interpretations.')
    extra = {f['id']:f for b in json.loads(gzip.decompress(DISPLAY.read_bytes()))['buildings'] for f in b['floors']}
    public = {f['id']:f for f in json.loads((PAGE/'facility-floors.json').read_bytes())['floors']}
    cells = json.loads((PAGE/'facility-cells.json').read_bytes())
    known = Counter(r['number'] for r in master['records'])
    refs = drawing_references(master, annotations or {})
    unplaced = {n for b in report['buildings'].values() for n in b['planOnly']}
    for f in geometry['floors']:
        code = f['buildingCode']
        key = f['id'].removeprefix('cad-')
        title = code + ' · ' + f['name']
        if code == '14':
            title = '14 · ' + ['Lower', 'Main', 'Upper'][int(key[-1])]
        view = centres(title, [[r['number'], *cad(r['anchorMetres'])] for r in f['rooms']])
        view['lines'] = ''.join(path(map(cad, item['pointsMetres'])) for item in f['primitives'])
        if key in extra:
            new_plans(view, f, extra[key], previous['plans'][key], saved['floors'][f['id']])
        else:
            level = '14-'+str(int(key[-1])+1) if code == '14' else key
            conflicts = {}
            matches = dict(facility_matches(f, public[level], cells[level], conflicts)) if level in public else {}
            proposals = dict(outline_proposals(f))
            stairs = {s['roomKeys'][0]: s for s in f['stairAreas'] if len(s['roomKeys']) == 1}
            areas = {r['roomKey']:r for r in f['regions']}
            for r in f['rooms']:
                number = r['number']
                if number not in unplaced:
                    continue
                unplaced.remove(number)
                region = areas[r['key']]
                outline = ''
                stair = stairs.get(r['key'])
                if known[number] == 1:
                    state, note = 'matched', 'Exact number in the registered model. It already has a record separate from the visitor labels.'
                elif reference := reference_match(r, refs):
                    state, note = reference
                elif number in matches:
                    outline = matches[number]
                    display = FACILITY_LABELS.get(number, 'an unnamed display area')
                    state, note = 'matched', f'This is the only drawing label inside {display}. The link stays in this private review.'
                elif number in conflicts:
                    state, note = 'review', f'The {number} label falls inside {conflicts[number]} on the visitor map. Confirm the current number.'
                elif stair and sh.Polygon(stair['ringsMetres'][0], stair['ringsMetres'][1:]).contains(sh.Point(r['anchorMetres'])):
                    outline = ''.join(path(map(cad, ring), True) for ring in stair['ringsMetres'])
                    state, note = 'matched', 'The source explicitly links this label to the stair footprint containing it.'
                elif number in proposals:
                    outline = proposals[number]
                    state, note = 'assumed', 'The drawing lines and door thresholds enclose one label. This proposed outline stays on the sheet.'
                elif region['status'] == 'closed-drawing-region-needs-review' and sh.Polygon(
                        region['ringsMetres'][0], region['ringsMetres'][1:]).contains(sh.Point(r['anchorMetres'])):
                    outline = area_path(drawing_area(region, r['anchorMetres']))
                    state, note = 'assumed', 'One label inside a closed drawing outline. The proposed outline is local to this sheet.'
                else:
                    state, note = 'review', 'No unique display match. Keep the original label here unless you know its current map number.'
                if outline:
                    view['fills']['room'] = view['fills'].get('room', '') + outline
                conflict = conflicts.get(number, '') if state == 'review' else ''
                if state == 'review' and number == '10-1042' and '10-1046' in note:
                    conflict = '10-1046'
                place(view, 'id-'+number, 'identity', state, number, cad(r['anchorMetres']), note,
                      span=21, outline=outline, use=r['name'], conflict=conflict)
        if view['items']:
            yield f['id'], view
    for panel, view in mixed_sheets(panels, folder):
        level = panel['label']
        note = ('The two plan outlines were paired with their drawing titles. '
                'This floor assignment stays in the private review and does not add a map location or route.')
        for r, (_, x, y) in zip(panel['rooms'], view['labels'], strict=True):
            if r['number'] not in unplaced:
                continue
            unplaced.remove(r['number'])
            place(view, 'id-'+r['number'], 'mixed', 'assumed', r['number'] + ' · ' + level,
                  [x, y], note, use=r['name'], span=26)
        if view['items']:
            yield 'mixed-'+panel['buildingCode']+'-'+panel['level'], view
    if unplaced:
        raise ValueError(f'Unlocated drawing IDs: {sorted(unplaced)}')


def review_recesses(previous, current):
    pending = {tuple(r['centreMm']): r for r in current}
    seen = set()
    for r in previous + current:
        at = tuple(r['centreMm'])
        if at not in seen:
            yield pending.get(at, r), at in pending
            seen.add(at)


def campus_views(report, previous, master, *, all_levels=False):
    from floor_details import outlines, drawing_xy
    from floor_tiles import HEADER
    from room_recesses import material_index, recesses
    pin = json.loads((PAGE/'visitor.json').read_bytes())
    if report['visitor'] != pin['sha256'] or report['visitor'] != previous['visitor']:
        raise ValueError('The two scans must use the same visitor release.')
    numbers = json.loads((PAGE/'model-numbers.json').read_bytes())['numbers']
    tiles = public_tiles(pin)
    for level, entry in report['levels'].items():
        candidates = list(review_recesses(previous['levels'][level]['review'], entry['review']))
        if not candidates and not all_levels:
            continue
        raw = gzip.decompress((PAGE/f'floor-details-{level}.bin').read_bytes())
        details = payload(raw)
        if details['tile'] != digest(tiles[level]):
            raise ValueError('Display and base tile versions differ.')
        tile = gzip.decompress(tiles[level])
        faces, encoded = decode(tile)
        labels = json.loads(encoded)
        common, plain = HEADER.unpack_from(tile)[3:]
        original, cells = outlines(faces[:plain//3], labels)
        marks = {tag: [x/1000, z/1000] for tag, x, _, z in labels}
        for fl, tag, x, _, z, *_ in numbers:
            if fl == level:
                marks.setdefault(tag, [x/1000, z/1000])
        view = centres('Campus · Floor '+level, [[key, *p] for key, p in marks.items()])
        view['source'] = 'Revit'
        view['fills']['room'] = ''.join(rings(v[1]) for v in details['rooms'].values())
        covered = set(details.get('coveredCells', []))
        view['fills']['room'] += ''.join(rings(v[4]) for i, v in enumerate(details['cells']) if i not in covered)
        view['lines'] = view['fills']['room']

        # Floor 1 spans three slab heights. Collect the registered sections
        # for each of them and check corrections on their own room plane.
        base = {'B': -2200, '1': -1000, '2': 4400, '3': 7400, '4': 10400}[level]
        heights = set()
        possible = {tuple(r['centreMm']) for r, _ in candidates}
        patches = {}
        displayed = [v[:2] for v in details['rooms'].values()] + [[v[1], v[4]] for v in details['cells']]
        for y, loops in list(original.values()) + [[v[1], v[4]] for v in cells] + displayed:
            if y % 1000 != 600:
                continue
            heights.add(base+y-600)
            outside, *holes = [np.reshape(r, (-1, 2)) for r in loops]
            for cut in recesses(sh.Polygon(outside, holes)):
                if cut.corner in possible:
                    patches[cut.corner] = y, cut
        floor = faces[:common//3]
        keep = np.ones(len(floor), bool)
        omitted = np.asarray(details['overhead'], dtype=int)//3
        keep[omitted[omitted < len(keep)]] = False
        # Include the cutaway additions as well as the retained base faces,
        # including the strips that bring corridors flush to room edges.
        mesh = raw[4:4 + int.from_bytes(raw[:4], 'little')]
        additions, _ = decode(mesh)
        combined = np.concatenate([floor[keep], additions[:HEADER.unpack_from(mesh)[3]//3]])
        tops = combined[np.ptp(combined[:, :, 1], axis=1) == 0]
        for name, colour in [('walkway', 0xdcebf2), ('staff', 0xdfb6bd), ('wall', 0xdeded9),
                             ('opening', 0x9ecbf1), ('stairs', 0xc8ded2)]:
            triangles = tops[tops[:, 0, 3] == colour][:, :, [0, 2]]
            surface = sh.union_all(sh.polygons(triangles), grid_size=1)
            view['fills'][name] = ''.join(path(np.asarray(ring.coords)/1000, True)
                                          for poly in sh.get_parts(surface) for ring in sh.get_rings(poly))
        for elevation in sorted(heights):
            for tree in material_index(master, elevation, drawing_xy):
                view['original'] += ''.join(path(np.asarray(ring.coords)/1000, True)
                                            for poly in sh.get_parts(tree.geometries)
                                            for ring in sh.get_rings(poly))
        for r, pending in candidates:
            key = tuple(r['centreMm'])
            y, cut = patches[key]
            if not pending and not any(
                    h == y and as_polygon(loops).buffer(1).covers(cut.patch)
                    for h, loops in displayed):
                raise ValueError(f'Unverified change at {level} {key}.')
            point = np.array(key)/1000
            names = [s for s in r['rooms'] if not s.startswith('cell-')]
            name = ' / '.join(names) or 'Unlabelled room'
            reason = r['reason'] if pending else 'The column sits between two wall returns'
            if reason == 'Check the opposite face':
                reason = 'Several room edges meet here'
            note = (reason + '. ' + ('The map keeps the recess until you decide.' if pending else
                    'The map connects the room edge. The model retains the column.'))
            place(view, 'edge-'+level+'-'+r['id'], 'recess', 'review' if pending else 'fixed',
                  name, point, note, span=6, use=f"{r['shape'].capitalize()} recess · {r['widthMm']} mm",
                  outline=path(np.asarray(cut.chord.coords)/1000))
        yield 'campus-'+level, view


def encode_views(views):
    ids = [r['id'] for v in views.values() for r in v['items']]
    if not ids or len(set(ids)) != len(ids):
        raise ValueError('Missing or duplicate review identifiers.')
    for view in views.values():
        anchors = np.array([item['at'] for item in view['items']] + [tag[1:] for tag in view['labels']])
        view['bounds'] = [*anchors.min(0), *anchors.max(0)]
    return serialize(dict(version=1, revision=digest(serialize(views))[:16], views=views))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('previous', 'report', 'analysis', 'drawings', 'master'):
        parser.add_argument('--'+key, type=Path, required=True)
    args = parser.parse_args()
    previous, report = (json.loads(p.read_bytes()) for p in (args.previous, args.report))
    if previous['drawings'] != report['drawings']:
        raise ValueError('Check changes to the drawing set before comparing scans.')
    annotations, master = read_master(args.master)
    views = dict(cad_views(args.analysis, args.drawings, report, previous, master, annotations))
    views.update(campus_views(report, previous, master))
    content = gzip.compress(encode_views(views), mtime=0)
    with tempfile.NamedTemporaryFile(dir=PRIVATE, delete=False) as tmp:
        tmp.write(content)
    Path(tmp.name).replace(PRIVATE/'floor-review.bin')
    print(len(views), 'sheets,', len(content), 'bytes')
    print(Counter((r['kind'], r['status']) for v in views.values() for r in v['items']))


if __name__ == '__main__':
    main()
