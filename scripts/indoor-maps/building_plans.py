"""Freeze an authorized CAD extraction, then derive independent indoor display plans.

The archived geometry is byte-for-byte source data. It never enters a web root.
The local review uses the original strokes. The visitor copy has no DWG handles,
source coordinates, control pairs, access decisions or local staff descriptions.
"""
import argparse
import gzip
import json
from pathlib import Path

import shapely as sh

from floor_tiles import PAGE, digest
from plan_symbols import shape, interpret, paired_walls
from plan_doors import open_walls

PRIVATE = PAGE.parents[2].parent / 'UNBC-private'
SOURCE = '5f2b1b7a91dab72d0a39528116cbbc1a1d74706bd7f9e41e9b7bcc7d7a8cbd44'
GEOMETRY = '863c08fdddc6047b3ed4202db84f631fe8dd20264c013aaf9f3b0968147b9fce'
LEVELS = {'02': [0, 1], '12': [1, 2], '19': [0, 1]}
DISPLAY = PAGE / 'building-plans.bin'


def freeze(folder, analysis, private):
    """Fail closed on a changed drawing or an unrelated prior interpretation."""
    inputs = {digest(p.read_bytes()) for p in folder.rglob('*') if p.is_file() and p.suffix.lower() == '.dwg'}
    data = (analysis / 'geometry.json').read_bytes()
    intake = (analysis / 'intake.json').read_bytes()
    if digest(data) != GEOMETRY or digest(intake) != json.loads(data)['intakeFileSha256']:
        raise ValueError('Check the extraction and its intake before updating the geometry pin.')
    metadata = json.loads(intake)
    if SOURCE != metadata['sourceSha256'] or {a['sha256'] for a in metadata['sourceFiles']} != inputs:
        raise ValueError('The drawings do not match the extraction.')
    private.mkdir(exist_ok=True, mode=0o700)
    path = private / f'geometry-{GEOMETRY}.json'
    if path.exists():
        if digest(path.read_bytes()) != GEOMETRY:
            raise ValueError('The saved source changed. Restore it before rebuilding.')
    else:
        with path.open('xb') as archive:
            archive.write(data)
    return path


def flat(points, height):
    # Drawing north is toward negative Z in a Three.js plan.
    return [v for x, y in points for v in (x, height, -y)]


def surface(polygon, height, simplify=False):
    if simplify:
        polygon = sh.set_precision(polygon, .01)
    return [v for tri in sh.constrained_delaunay_triangles(polygon).geoms
            for v in flat(tri.exterior.coords[:3], height)]


def sides(points, height):
    for a, b in zip(points, points[1:]):
        yield from flat([a, b], 0)
        yield from flat([b], height)
        yield from flat([a], 0)
        yield from flat([b, a], height)


def edges(points, height):
    return [v for a, b in zip(points, points[1:]) for v in flat([a, b], height)]


def wall_mesh(polygons):
    for poly in polygons:
        yield from surface(poly, 2.7)
        for ring in [poly.exterior, *poly.interiors]:
            yield from sides(ring.coords[:], 2.7)


def display_walls(walls):
    # Dissolve overlapping paired wall strips. Simplify as a single topology
    # so separate walls stay separate. Never bridge a gap to force closure.
    original = sh.union_all(walls, grid_size=.001)
    result = original.simplify(.015, preserve_topology=True)
    if not result.is_valid or sh.get_num_geometries(result) != sh.get_num_geometries(original):
        raise ValueError('Simplification changed wall connectivity.')
    return list(sh.get_parts(sh.set_precision(result, .01)))


def display_lines(floor, features):
    # Only a recognized door gets a threshold in place of its swing.
    retired = {h for d in features['doors'] for h in d['arcs'] + d['leaves']}
    cuts = {}
    for d in features['doors']:
        yield from d['stubs']
        # Trim only named lines between the jambs. A long outline may
        # continue on both sides of the doorway and must survive there.
        if d.get('trimLines'):
            band = sh.LineString(d['span']).buffer(.25, cap_style='flat')
            for handle in d['trimLines']:
                cuts.setdefault(handle, []).append(band)
    # Treads already have a dedicated layer. Only remove exact full lines.
    treads = {tuple(sorted(map(tuple, t['pointsMetres']))) for stair in floor['stairs'] for t in stair['treads']}
    unique = set()
    for item in floor['primitives']:
        if item['sourceHandle'] in retired:
            continue
        line = sh.LineString(item['pointsMetres']).simplify(.018, preserve_topology=True)
        for band in cuts.get(item['sourceHandle'], []):
            line = line.difference(band)
        for part in sh.get_parts(line):
            for a, b in zip(part.coords[:], part.coords[1:]):
                key = tuple(sorted((a, b)))
                if a != b and key not in unique and key not in treads:
                    unique.add(key)
                    yield [a, b]


def rooms_and_regions(floor, features):
    rooms, regions, seen = [], [], set()
    areas = {r['roomKey']: r for r in floor['regions']}
    for i, label in enumerate(floor['rooms']):
        x, y = label['anchorMetres']
        name = label['name']
        if features and name.lower() not in {
            'corridor', 'vestibule', 'circulation', 'hallway', 'entry', 'office', 'meeting',
            'washroom', 'shower', 'stair', 'storage', 'workshop', 'garage', 'lunch room', 'lunchroom',
        }:
            name = ''
        room = dict(number=label['number'], name=name, at=[x, -y], boundary='point')
        rooms.append(room)
        area = areas[label['key']]
        if features and (area['status'] != 'closed-drawing-region-needs-review'
                         or features['regions'].get(label['key'], {}).get('preferDisplay')):
            area = features['regions'].get(label['key'], area)
        if not area['ringsMetres']:
            continue
        poly = shape(area)
        if not poly.covers(sh.Point(x, y)):
            continue
        shared = area['status'] == 'shared-drawing-region'
        room['boundary'] = 'shared' if shared else 'single'
        key = sh.normalize(poly).wkb
        if key in seen:
            continue
        seen.add(key)
        regions.append(dict(room=i, shared=shared, positions=surface(poly, 0, bool(features))))
    return rooms, regions


def plan(floor, features):
    detailed = features is None
    rooms, regions = rooms_and_regions(floor, features)
    walls = list(paired_walls(floor))
    if features:
        walls.extend(sh.Polygon(ring) for ring in features['corners'])
        walls = open_walls(walls, features['doors'])
    lines = ([item['pointsMetres'] for item in floor['primitives']] if detailed else display_lines(floor, features))
    output = dict(id=floor['id'].removeprefix('cad-'), name=floor['name'].removeprefix('Drawing ').capitalize(),
                  rooms=rooms, regions=regions, traces=[],
                  walls=list(wall_mesh(walls if detailed else display_walls(walls))),
                  strokes=[v for line in lines for v in edges(line, .04)],
                  doors=[v for door in floor['doors'] for v in sides(door['closedLeafMetres'], 2.1)] if detailed else [],
                  stairs=[v for stair in floor['stairAreas'] for v in surface(shape(stair), .02, not detailed)],
                  treads=[v for stair in floor['stairs'] for tread in stair['treads']
                          for v in edges(tread['pointsMetres'], .05)])
    if not detailed:
        # A centimetre display grid is independent of the archive and never
        # feeds registration, navigation, enclosure recovery or a later run.
        def display(values):
            return [round(v, 2) for v in values]
        output['openings'] = [dict(span=display([v for x, y in d['span'] for v in (x, -y)]),
                                   betweenRooms=d['betweenRooms']) for d in features['doors']]
        for key in ['walls', 'stairs', 'treads', 'strokes']:
            output[key] = display(output[key])
        for r in regions:
            r['positions'] = display(r['positions'])
        for r in rooms:
            r['at'] = display(r['at'])
    return output


def packet(floors, features=None):
    buildings = []
    for code, levels in LEVELS.items():
        keys = [f'cad-{code}-{i}' for i in levels]
        drawings = [plan(floors[k], features[k] if features is not None else None) for k in keys]
        buildings.append(dict(code=code, floors=drawings))
    return dict(format='reviter-drawing-preview', version=1, routingEligible=False, buildings=buildings)


def serialize(result):
    return json.dumps(result, allow_nan=False, separators=(',', ':')).encode()


def rebuild(path, output, recognize=False):
    if output.resolve() in {path.resolve(), path.parent / 'building-details.json', path.parent / 'building-features.json'}:
        raise ValueError('The visitor copy needs a separate output.')
    data = path.read_bytes()
    if digest(data) != GEOMETRY:
        raise ValueError('Rebuild only from the intact detailed archive.')
    source = json.loads(data)
    if source['sourceSha256'] != SOURCE or source['coordinateSystem'] != 'building-local-metres':
        raise ValueError('Unexpected plan registration.')
    floors = {f['id']: f for f in source['floors']}
    detailed = packet(floors)
    (path.parent / 'building-details.json').write_bytes(serialize(detailed))
    # Recognition is a separate, persisted build step. Ordinary display rebuilds
    # never fit new symbols or depend on the original drafting application.
    ledger = path.parent / 'building-features.json'
    if recognize:
        features = {k: interpret(f) for k, f in floors.items() if f['buildingCode'] in LEVELS}
        result = dict(version=1, geometry=GEOMETRY, floors=features)
        if ledger.exists() and ledger.read_bytes() != serialize(result):
            backup = ledger.with_name('building-features-' + digest(ledger.read_bytes()) + '.json')
            if not backup.exists():
                backup.write_bytes(ledger.read_bytes())
        ledger.write_bytes(serialize(result))
    saved = json.loads(ledger.read_bytes())
    if saved['geometry'] != GEOMETRY or saved['version'] != 1:
        raise ValueError('Use the matching interpretation of the detailed source.')
    visitor = packet(floors, saved['floors'])
    for full, simple in zip(detailed['buildings'], visitor['buildings'], strict=True):
        for a, b in zip(full['floors'], simple['floors'], strict=True):
            if [r['number'] for r in a['rooms']] != [r['number'] for r in b['rooms']]:
                raise ValueError('Display simplification lost a label.')
            print(a['id'], len(a['rooms']), 'labels, strokes', len(a['strokes']) // 6, '→', len(b['strokes']) // 6,
                  'wall triangles', len(a['walls']) // 9, '→', len(b['walls']) // 9)
    output.write_bytes(gzip.compress(serialize(visitor), compresslevel=9, mtime=0))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--drawings', type=Path)
    parser.add_argument('--analysis', type=Path)
    parser.add_argument('--recognize', action='store_true', help='Reinterpret symbols from the frozen archive.')
    parser.add_argument('--output', type=Path, default=DISPLAY)
    args = parser.parse_args()
    if bool(args.drawings) != bool(args.analysis):
        parser.error('Supply both drawings and analysis to freeze, or neither to rebuild.')
    saved = (freeze(args.drawings, args.analysis, PRIVATE) if args.drawings else PRIVATE / f'geometry-{GEOMETRY}.json')
    rebuild(saved, args.output, bool(args.drawings) or args.recognize)
