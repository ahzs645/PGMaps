"""Find missing display numbers in the registered UNBC master. Never export source names or routes."""
import argparse
from collections import Counter, defaultdict
import csv
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import struct
from zipfile import ZipFile

import numpy as np
import shapely as sh

from lower_levels import lower_numbers
from room_master import FLOORS, projector, read_master


HERE = Path(__file__).resolve().parent
PAGE = HERE.parents[1] / 'src/pages/dev-indoor-maps'


def visitor_floor(archive, floor):
    tile, = (k for k in archive.namelist() if k.startswith(f'assets/{floor}-') and k.endswith('.bin'))
    data = archive.read(tile)
    raw = gzip.decompress(data)
    _, count, length, _, plain = struct.unpack_from('<5I', raw)
    labels = json.loads(raw[20 + 16 * count + 4 * length:])
    vertices = np.frombuffer(raw, '<i4', 4 * count, 20).reshape(4, count).T
    faces = vertices[np.frombuffer(raw, '<i4', plain, 20 + 16 * count).cumsum().reshape(-1, 3)]
    flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
    triangles = sh.polygons(flat[:, :, [0, 2]])
    index = sh.STRtree(triangles)
    details = gzip.decompress((PAGE / f'floor-details-{floor}.bin').read_bytes())
    packet = json.loads(details[4 + struct.unpack_from('<I', details)[0]:])
    if packet['tile'] != sha256(data).hexdigest():
        raise ValueError('Rebuild floor details with the pinned visitor first.')

    def visible(point, height):
        hits = index.query(point, predicate='intersects')
        if not len(hits):
            return False
        tops = flat[hits, 0, 1]
        return tops.max() == height and not np.isin(flat[hits[tops == height], 0, 3],
                                                      [0xbdd5c9, 0xc8ded2, 0x9ecbf1, 0xdeded9]).any()

    return {name for name, *_ in labels}, visible, packet['rooms']


def locate(record, native, project, base, visible):
    # Intersect this identity's registered area with its own native region.
    # Shared suites keep their individual numbers. No nearest-room guesses.
    footprint = project(record)
    if footprint.area == 0:
        return
    pieces = [footprint.intersection(project(region)) for region in native]
    inside = sh.union_all(pieces)
    if inside.area < max(100000, footprint.area * 0.4):
        return
    # Flat public tints are 25 mm above the local slab, raised tops 600 mm.
    # Native split levels can be a metre or more away from their menu floor.
    slab = round((record['elevationFeet'] - base) * 304.8)
    for piece in sorted(sh.get_parts(inside), key=lambda shape: -shape.area):
        if piece.area < 100000:
            continue
        for at in (piece.centroid, piece.representative_point()):
            point = sh.Point(round(at.x), round(at.y))
            if not piece.contains(point):
                continue
            for rise in (600, 25):
                if visible(point, slab + rise):
                    return [int(point.x), slab + rise, int(point.y)]


def review_shared_suite(numbers, labels, visible, surfaces):
    """Resolve the manual number on the shared 10-1040 top, in display space only."""
    # The two drawing tags are separate. The manual kitchen mark sits
    # in the admin area. Use the two reviewed points on this same slab
    # without adding a wall, a route key or an alias between the rooms.
    tags = [['1', '10-1042', -25100, 2600, -156700], ['1', '10-1046', -24700, 2600, -151800]]
    names = {row[1] for row in tags}
    current = [row for row in numbers if row[0] == '1' and row[1] in names]
    if (current != [['1', '10-1046', -25243, 2600, -155790]]
            or '10-1040' not in labels or names.intersection(labels)):
        raise ValueError('Recheck the numbers in the 10-1040 suite.')
    height, rings, *_ = surfaces['10-1040']
    outer, *holes = [np.reshape(ring, (-1, 2)) for ring in rings]
    suite = sh.Polygon(outer, holes)
    for _, number, x, y, z in tags:
        point = sh.Point(x, z)
        if y != height or not suite.contains(point) or not visible(point, y):
            raise ValueError(f'Recheck the shared surface at {number}.')
    numbers.remove(current[0])
    numbers.extend(tags)
    numbers.sort(key=lambda row: (FLOORS.index(row[0]), row[1]))


def add_round_room(numbers, surfaces):
    """The sign on the ramp wall reads 7-239. The room has no label in the visitor or the master."""
    from round_room import NUMBER
    x, z = 24900, 82500
    height, rings, *_ = surfaces[NUMBER]
    if not sh.Polygon(np.reshape(rings[0], (-1, 2))).contains(sh.Point(x, z)):
        raise ValueError(f'Recheck the label of {NUMBER}.')
    numbers[:] = [row for row in numbers if row[:2] != ['1', NUMBER]] + [['1', NUMBER, x, height, z]]
    numbers.sort(key=lambda row: (FLOORS.index(row[0]), row[1]))


def prepare(master, report):
    marks, data = read_master(master)
    project = projector(data['alignment'])
    elevations = {level['id']: level['elevationFeet'] for level in data['nativeLevels']}
    regions = defaultdict(list)
    for level in data['nativeExploreMapping']['levels']:
        for region in level['regions']:
            for key in region['roomKeys']:
                regions[level['levelId'], key].append(region)
    decisions = {r['roomKey']: r for r in data['reviewedPlaceLabels']['labels']}
    aliases = {r['placeRoomKey']: r['number'] for r in decisions.values() if r['action'] == 'alias'}
    canonical = {r['roomKey']: marks[r['placeRoomKey']]['number'] for r in decisions.values()
                 if r['action'] == 'alias' and r['placeRoomKey'] in marks}
    visitor = sha256((HERE / 'visitor.zip').read_bytes()).hexdigest()
    if visitor != json.loads((PAGE / 'visitor.json').read_bytes())['sha256']:
        raise ValueError('Visitor archive has changed.')
    rows, numbers = [], []
    with ZipFile(HERE / 'visitor.zip') as archive:
        for floor, group in zip(FLOORS, data['floors']):
            labels, visible, surfaces = visitor_floor(archive, floor)
            rooms = [r for r in data['records'] if r['levelId'] in group['levelIds'] and r['number']]
            counts = Counter(r['number'] for r in rooms)
            for room in sorted(rooms, key=lambda r: r['number']):
                number, key = room['number'], room['key']
                if number in labels:
                    continue
                mark = marks.get(key)
                # The directory keeps its original level on split storeys.
                # Require the same key, campus floor and actual slab elevation.
                native = [region for level in group['levelIds']
                          if abs(elevations[level] - room['elevationFeet']) < 0.001
                          for region in regions[level, key]]
                if room['stair'] or room['circulation']:
                    why = 'Stair or circulation'
                elif key in decisions:
                    why = 'Alias' if decisions[key]['action'] == 'alias' else 'Retired'
                elif counts[number] > 1:
                    why = 'Duplicate on this floor'
                elif (not mark or mark['number'] != number or mark['levelId'] != room['levelId']
                      or not re.fullmatch(r'[0-9]{2}-[A-Z0-9-]+', number)):
                    why = 'Unverified identity'
                elif not native:
                    why = 'No linked native region'
                elif point := locate(room, native, project, group['elevationFeet'], visible):
                    numbers.append([floor, number, *point, *([aliases[key]] if key in aliases else [])])
                    why = 'Matched'
                else:
                    why = 'No clear floor match'
                source = (mark.get('source') or {}).get('number') if mark else None
                rows.append([floor, number, why, canonical.get(key, aliases.get(key, '')), source])
            if floor == '1':
                review_shared_suite(numbers, labels, visible, surfaces)
                add_round_room(numbers, surfaces)
                rows = [row for row in rows if row[:2] != ['1', '10-1046']]
                rows.append([floor, '10-1042', 'Reviewed display point', '10-1040', 'Drawing'])
                rows.append([floor, '10-1046', 'Relocated display point', '10-1040', 'Manual'])
            summary = Counter(row[2] for row in rows if row[0] == floor)
            print(floor, dict(summary))
    if report:
        with report.open('w', newline='') as output:
            writer = csv.writer(output)
            writer.writerow(['Floor', 'Number absent from drawing labels', 'Review result', 'Related number',
                             'Number source in master'])
            writer.writerows(rows)
    numbers.extend(lower_numbers())
    return {'visitor': visitor, 'numbers': numbers}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('master', type=Path)
    parser.add_argument('--report', type=Path, help='Local CSV of missing labels and exclusions')
    args = parser.parse_args()
    packet = prepare(args.master, args.report)
    (PAGE / 'model-numbers.json').write_text(json.dumps(packet, separators=(',', ':')) + '\n')
