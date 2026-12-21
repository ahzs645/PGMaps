"""Offline indoor geometry and optional DWG coverage audit. Keep reports private."""

import argparse
import csv
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, digest, public_tiles
from room_master import FLOORS
from room_recesses import scan_level
from building_plans import DISPLAY, GEOMETRY, PRIVATE


def sheet_tags(objects, points):
    """Associate tags by a near-plan viewport, never by the first number after the dash.

    Some sheets overlap. This is a coverage diagnostic, not a plan-to-world
    transform. Ignore the paper viewport and decline perspective or rotated plans.
    """
    windows = defaultdict(list)
    for obj in objects:
        if obj.get('entity') != 'VIEWPORT' or not obj.get('ownerhandle') or obj.get('VIEWSIZE', 0) < 100:
            continue
        x, y, z = obj['VIEWDIR']
        if z <= 0 or np.hypot(x, y) > .001 * z or abs(obj['VIEWTWIST']) > .001 or obj['height'] <= 0:
            continue
        centre = np.array(obj['VIEWCTR']) + obj['view_target'][:2]
        half = np.array([obj['width'] / obj['height'], 1]) * obj['VIEWSIZE'] / 2
        windows[obj['ownerhandle'][-1]].append((centre, half))
    for obj in objects:
        if obj.get('object') != 'LAYOUT' or not re.match(r'^\d\d\s', obj['layout_name']):
            continue
        name = obj['layout_name']
        panes = windows[obj['block_header'][-1]]
        yield name, {label for label, point in points if label.startswith(name[:2] + '-')
                     and any((np.abs(point - centre) <= half).all() for centre, half in panes)}


def read_cad(folder):
    """Read attributes by owning block. Neither entity order nor file names identify a plan."""
    drawings, records, sheets = {}, defaultdict(list), defaultdict(set)
    by_sheet = defaultdict(set)
    for path in sorted(folder.rglob('*')):
        if not path.is_file() or path.suffix.lower() != '.dwg':
            continue
        key = digest(path.read_bytes())
        if key in drawings:
            drawings[key]['copies'].append(path.name)
            continue
        with tempfile.TemporaryDirectory() as work:
            target = Path(work) / 'drawing.json'
            subprocess.run(['dwgread', '-O', 'minJSON', '-o', str(target), str(path.resolve())], check=True)
            objects = json.loads(target.read_bytes())['OBJECTS']
        attrs = defaultdict(dict)
        layers, points = [], []
        for obj in objects:
            if obj.get('object') == 'LAYOUT':
                match = re.match(r'^(\d\d)\s', obj['layout_name'])
                if match:
                    sheets[match[1]].add(obj['layout_name'])
            if obj.get('object') == 'LAYER':
                layers.append(obj['name'])
            if obj.get('entity') == 'ATTRIB' and obj.get('tag') in ('ROOMNUM', 'ROOMUSE'):
                text = obj.get('text_value', '').strip()
                attrs[obj['ownerhandle'][-1]][obj['tag']] = text
                if obj['tag'] == 'ROOMNUM':
                    point = obj.get('alignment_pt') or obj['ins_pt']
                    points.append((text.strip('" ').upper(), np.asarray(point[:2])))
        for sheet, tags in sheet_tags(objects, points):
            by_sheet[sheet].update(tags)
        drawings[key] = dict(copies=[path.name], layers=layers, blocks=len(attrs))
        for item in attrs.values():
            number = item.get('ROOMNUM', '').strip('" ').upper()
            records[number].append(item.get('ROOMUSE', ''))
    if not drawings:
        raise ValueError('No DWGs found.')
    return drawings, records, sheets, by_sheet


def facilities():
    """Use the public directory and entrance key, including stops without a coloured top."""
    source = """
    import { destinations } from './src/pages/dev-indoor-maps/facilityRoutes.ts'
    import { sportRoom } from './src/pages/dev-indoor-maps/sportCentre.ts'
    console.log(JSON.stringify([...destinations.map(d => d.id), sportRoom]))
    """
    root = PAGE.parents[2]
    result = subprocess.check_output([root / 'node_modules/.bin/tsx', '-e', source], cwd=root)
    return set(json.loads(result))


def floor_audit(level, tile, numbers, master=None):
    from floor_details import drawing_xy
    raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
    data = payload(raw)
    if data['tile'] != digest(tile):
        raise ValueError(f'{level}: stale display details.')
    drawing = gzip.decompress(tile)
    faces, labels = decode(drawing)
    ends = HEADER.unpack_from(drawing)
    extra, _ = decode(raw[4:4 + int.from_bytes(raw[:4], 'little')])
    base = {'B': -2200, '1': -1000, '2': 4400, '3': 7400, '4': 10400}[level]
    tops = extra[(extra[:, 0, 3] == 0xdeded9) & (np.ptp(extra[:, :, 1], axis=1) == 0)]
    walls = [(int(y)-610, sh.union_all(sh.polygons(tops[tops[:, 0, 1] == y][:, :, [0, 2]]), grid_size=1))
             for y in np.unique(tops[:, 0, 1])]
    names = {s[0] for s in json.loads(labels)}
    aliases = {}
    for floor, name, x, y, z, *alias in numbers:
        if floor != level:
            continue
        names.add(name)
        names.update(alias)
        if name not in data['rooms']:
            for i, (_, height, _, _, rings) in enumerate(data['cells']):
                if y != height:
                    continue
                outer, *holes = [np.reshape(r, (-1, 2)) for r in rings]
                if sh.Polygon(outer, holes).contains(sh.Point(x, z)):
                    aliases.setdefault(f'cell-{i}', []).append(name)
    review = []
    for item, owners, reason in scan_level(faces[:ends[3] // 3], data['rooms'], data['cells'],
                                           data['overhead'], walls, base, master, drawing_xy):
        rooms = [name for tag in owners for name in aliases.get(tag, [tag])]
        fingerprint = digest(raw + item.patch.wkb)[:16]
        review.append(dict(id=fingerprint, floor=level, rooms=rooms, shape=item.kind,
                           centreMm=list(item.corner), widthMm=round(item.chord.length),
                           reason=reason or 'Eligible pair still visible'))
    if len(data.get('roomDoors', [])) % 12:
        raise ValueError(f'{level}: partial door marker.')
    return names, dict(rooms=len(data['rooms']), cells=len(data['cells']),
                       roomDoors=len(data.get('roomDoors', [])) // 12, review=review)


def coverage(records, sheets, mapped):
    buildings = {}
    for code in sorted(set(sheets) | {key[:2] for key in records if re.match(r'^\d\d-', key)}):
        keys = {key for key in records if key.startswith(code + '-')}
        known = {key for key in mapped if key.startswith(code + '-')}
        buildings[code] = dict(sheets=sorted(sheets.get(code, ())), tags=len(keys), matched=len(keys & known),
                               mappedOnly=sorted(known - keys), planOnly=sorted(keys - known),
                               missingBuilding=not known)
    return buildings


def symbol_review():
    saved = json.loads((PRIVATE / 'building-features.json').read_bytes())
    raw = (PRIVATE / f'geometry-{GEOMETRY}.json').read_bytes()
    if saved['geometry'] != GEOMETRY or digest(raw) != GEOMETRY:
        raise ValueError('The interpretation belongs to a different detailed plan.')
    floors = {f['id']: f for f in json.loads(raw)['floors']}
    plans = json.loads(gzip.decompress(DISPLAY.read_bytes()))
    for building in plans['buildings']:
        for level in building['floors']:
            key = 'cad-' + level['id']
            features, floor = saved['floors'][key], floors[key]
            if len(level['openings']) != len(features['doors']):
                raise ValueError('Display counts changed. Rebuild the plans before comparing symbols.')
            arcs = {p['id']: p for p in floor['primitives'] if p['type'] == 'ARC'}
            pending = []
            for handle in features['review']:
                x, y = arcs[handle]['centreMetres']
                label = min(floor['rooms'], key=lambda r: sh.Point(r['anchorMetres']).distance(sh.Point(x, y)))
                pending.append(dict(arc=handle, nearest=label['number'], centreMetres=[x, y]))
            yield level['id'], dict(name=level['name'], openings=len(level['openings']),
                                    corners=len(features['corners']), review=pending,
                                    boundaries={r['number']: r['boundary'] for r in level['rooms']
                                                if r['boundary'] != 'single'})


def decisions(report):
    """Each row is an observation, never an edit to geometry or access."""
    yield ['Check', 'Level or drawing', 'Room or nearest label', 'Evidence', 'Decision', 'Notes']
    for key, floor in report.get('plans', {}).items():
        for arc in floor['review']:
            x, y = arc['centreMetres']
            yield ['Door or other symbol', key, arc['nearest'],
                   f"{arc['arc']} at drawing ({x:.3f}, {y:.3f}) m", '', '']
        for room, kind in floor['boundaries'].items():
            yield ['Room boundary', key, room, 'Shared area' if kind == 'shared' else 'Label only', '', '']
    for level, floor in report['levels'].items():
        for r in floor['review']:
            x, z = r['centreMm']
            yield [r['shape'].capitalize() + ' recess', level, ', '.join(r['rooms']),
                   f"{r['reason']} · ({x}, {z}) mm · {r['widthMm']} mm wide · {r['id']}", '', '']
    for building in report.get('buildings', {}).values():
        for room in building['planOnly']:
            sheets = [k for k, v in report['sheets'].items() if room in v['planOnly']]
            yield ['Drawing ID', ', '.join(sheets), room, 'No exact match in display or directory', '', '']


def audit(folder=None, master=None):
    pin = json.loads((PAGE / 'visitor.json').read_bytes())
    packet = json.loads((PAGE / 'model-numbers.json').read_bytes())
    if packet['visitor'] != pin['sha256']:
        raise ValueError('Room numbers are for another visitor release.')
    tiles = public_tiles(pin)
    result = dict(visitor=pin['sha256'], levels={})
    mapped = set()
    for level in FLOORS:
        keys, details = floor_audit(level, tiles[level], packet['numbers'], master)
        result['levels'][level] = details
        mapped.update(keys)
    if folder:
        drawings, records, sheets, by_sheet = read_cad(folder)
        mapped.update(key for key in facilities() if re.match(r'^\d\d-\d', key))
        if DISPLAY.exists():
            plans = json.loads(gzip.decompress(DISPLAY.read_bytes()))
            for building in plans['buildings']:
                mapped.update(room['number'] for f in building['floors'] for room in f['rooms'])
        result['sheets'] = {k: dict(tags=len(v), matched=len(v & mapped), planOnly=sorted(v - mapped))
                            for k, v in sorted(by_sheet.items())}
        result.update(drawings=drawings, buildings=coverage(records, sheets, mapped),
                      ambiguous={k: v for k, v in records.items() if len(v) != 1 or not re.fullmatch(r'\d\d-[A-Z0-9-]+', k)},
                      uses={k: v for k, v in records.items() if k not in mapped})
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--drawings', type=Path, help='Local DWG folder. Requires dwgread and installed web dependencies.')
    parser.add_argument('--output', required=True, type=Path, help='New local JSON outside the project.')
    parser.add_argument('--plans', action='store_true', help='Include local CAD interpretation and uncertain labels.')
    parser.add_argument('--master', type=Path, help='Check remaining recesses against the registered Revit model.')
    parser.add_argument('--decisions', type=Path, help='New local review CSV outside the project.')
    args = parser.parse_args()
    if any(p and p.resolve().is_relative_to(PAGE.parents[2]) for p in [args.output, args.decisions]):
        parser.error('Keep the private review outside the repository.')
    from room_master import read_master
    report = audit(args.drawings, read_master(args.master)[1] if args.master else None)
    if args.plans:
        report['plans'] = dict(symbol_review())
    if args.decisions:
        with args.decisions.open('x', newline='', encoding='utf-8-sig') as target:
            csv.writer(target).writerows(decisions(report))
    with args.output.open('x') as target:
        json.dump(report, target, indent=2)
        target.write('\n')
    for level, row in report['levels'].items():
        print(level, row['roomDoors'], 'optional thresholds,', len(row['review']), 'recesses for review')
    for code, row in report.get('buildings', {}).items():
        print(code, row['matched'], 'of', row['tags'], 'distinct drawing IDs matched')
