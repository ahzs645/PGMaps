"""Compare source floor finishes with the shipped display. Write a loopback-only review."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import tempfile

import numpy as np
import shapely as sh

from building_plans import DISPLAY, PRIVATE
from corridor_finishes import edge_posts, WALK
from floor_details import drawing_xy
from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, digest, public_tiles
from review_map import as_polygon, centres, encode_views, path, place
from room_master import read_master
from room_fronts import office_divider
from room_recesses import material_index, recesses
from room_walls import horizontal


BASES = {'B': -2200, '1': -1000, '2': 4400, '3': 7400, '4': 10400}
ROOMS = [0xbba9e6, 0xf1f2f4, 0xffce7c, 0xa1d9bf, 0xffdb95, 0xc9b9ed, 0xeab9d4,
         0xf7cea0, 0xdcd7ed, 0xbce7f1, 0xbde5ef, 0xffd28c]
STEPS = [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9, 0xd3d6d4]


# Preserve the original pin, including its source outline, after accepting
# a change. Validate the rendered footprint before recording the answer.
OFFICE = 'campus-1-0-41042-154320'
LAB = 'campus-B--2200-42984--163240'


def link_decisions(view, rooms, shown):
    for item in view['items']:
        if item['id'] == OFFICE:
            divider, _, _ = office_divider(rooms)
            if shown.intersection(divider).area > 1:
                raise ValueError('The office divider is covered by a room.')
            first, second = [as_polygon(rooms[k][1]) for k in ('03-011', '03-015')]
            if not 138 < first.distance(second) < 142 or not first.contains(sh.Point(41042, 154320)):
                raise ValueError('Recheck the office picks on both sides of the post.')
            item.update(name='03-011 · Office', accepted='Connect divider',
                        note='The 400 mm square post sits between 03-011 and meeting room 03-015. '
                             'Both wall faces continue across it with 140 mm spacing. '
                             'The source plan retains the post and both returns.')
        elif item['id'] == LAB:
            if item['status'] != 'fixed' or not as_polygon(rooms['10-B512'][1]).contains(sh.Point(42984, -163240)):
                raise ValueError('Recheck the Materials Lab finish and pick outline.')
            item.update(name='10-B512 · Materials Lab', accepted='Simplify finish',
                        note='The drawing shows a 700 mm square beside the wall return. '
                             'Two model sections match the 750 mm cutout. '
                             'The room finish covers the cutout and stops at the original wall.')
        else:
            continue
        item.pop('finish', None)
        item.update(status='resolved', choices=[item['accepted'], 'Restore detail'])


def outline(area):
    return ''.join(path(np.asarray(r.coords) / 1000, True)
                   for p in sh.get_parts(area) for r in sh.get_rings(p))


def holes(area):
    """Compact post-sized interruptions, including the small CAD grid seams."""
    for p in sh.get_parts(area):
        for ring in p.interiors:
            hole = sh.Polygon(ring)
            if not 4500 <= hole.area <= 1250000:
                continue
            rect = hole.minimum_rotated_rectangle
            sides = np.linalg.norm(np.diff(sh.get_coordinates(rect), axis=0), axis=1)
            if max(sides) <= 1.65 * min(sides) and hole.area >= .48 * rect.area:
                yield hole


def classify(shape, shown, support, barriers):
    """A missing slab or real opening always vetoes a suggested fill."""
    if barriers is not None and shape.intersection(barriers).area > 1:
        return 'protected', 'A wall, door or stair crosses this area. Keep it clear.'
    if support is not None and not support.covers(shape):
        return 'protected', 'The floor stops here. Keep the opening unless the source drawing is corrected.'
    if shown.intersection(shape).area >= .97 * shape.area:
        return 'fixed', 'The simplified finish already covers this footprint.'
    return 'review', 'The display still has a gap. Check the source before changing the finish.'


def mark(view, key, shape, kind, state, note, *, owner='', evidence='', finish=None):
    centre = shape.centroid
    x, z = centre.coords[0]
    location = f'{key}-{round(x)}-{round(z)}'
    if any(item['id'] == location for item in view['items']):
        return
    if not owner and view['labels']:
        label, a, b = min(view['labels'], key=lambda r: (r[1]*1000-x)**2 + (r[2]*1000-z)**2)
        if np.hypot(a*1000-x, b*1000-z) < 25000:
            owner = 'Near ' + label
    rect = shape.minimum_rotated_rectangle
    width, depth = sorted(np.linalg.norm(np.diff(sh.get_coordinates(rect), axis=0), axis=1)[:2])
    name = owner or view['title']
    place(view, location, kind, state, name, (x/1000, z/1000), ' '.join(filter(bool, [evidence, note])),
          span=round(max(4, depth/100)), outline=outline(shape),
          **(dict(finish=finish) if finish and state == 'review' else {}),
          use=f'{width:.0f} × {depth:.0f} mm · {view["title"]}')


def view_layers(view, before, after):
    view['source'] = 'Source plan'
    view['original'] = ''.join(outline(a) for a in before.values())
    view['fills'] = {k: outline(v) for k, v in after.items()}
    view['lines'] = view['fills'].get('room', '')


def layers(flat, y):
    return dict(walkway=sh.union_all([horizontal(flat, y+i, [WALK[0]]) for i in (0, 1)], grid_size=1),
                staff=sh.union_all([horizontal(flat, y+i, [WALK[1]]) for i in (0, 1)], grid_size=1),
                room=horizontal(flat, y+575, ROOMS), wall=horizontal(flat, y+585, [0xdeded9]),
                opening=horizontal(flat, y, [0x9ecbf1]))


def campus(master):
    names = {r['number']: r['name'] for r in master['records'] if r.get('number') and r.get('name')}
    tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
    for level, base in BASES.items():
        raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
        data = payload(raw)
        if data['tile'] != digest(tiles[level]):
            raise ValueError('Regenerate the display from the current visitor release.')
        tile = gzip.decompress(tiles[level])
        faces, tags = decode(tile)
        floor = faces[:HEADER.unpack_from(tile)[3] // 3]
        keep = np.ones(len(floor), bool)
        retired = np.asarray(data['overhead'], int) // 3
        keep[retired[retired < len(keep)]] = False
        mesh = raw[4:4 + int.from_bytes(raw[:4], 'little')]
        additions = decode(mesh)[0][:HEADER.unpack_from(mesh)[3] // 3]
        additions[:, :, 1] -= base
        active = np.concatenate([floor[keep], additions])
        source = floor[np.ptp(floor[:, :, 1], axis=1) == 0]
        display = active[np.ptp(active[:, :, 1], axis=1) == 0]
        heights = np.unique(source[np.isin(source[:, 0, 3], [*WALK, *ROOMS]), 0, 1])
        for y in sorted({int(v) - (575 if v % 1000 == 600 else 0) for v in heights if v % 1000 in (25, 600)}):
            h = base + y - 25
            slab = horizontal(source, y-20, [0xf7f7f5])
            if slab.is_empty:
                continue
            key = f'campus-{level}-{h}'
            title = 'Campus · ' + ('Basement' if level == 'B' else 'Floor ' + level)
            labels = []
            for n, x, height, z in json.loads(tags):
                if height not in (y, y+575):
                    continue
                name = names.get(n, '')
                if name.lower() in ('general collections', 'stack area'):
                    name = 'Library stacks'
                labels.append([n + (' · ' + name if name else ''), x/1000, z/1000])
            view = centres(title, labels)
            before, after = layers(source, y), layers(display, y)
            steps = active[np.isin(active[:, 0, 3], STEPS) & (active[:, :, 1].max(1) >= y-25)
                           & (active[:, :, 1].min(1) <= y+585)]
            after['stairs'] = sh.union_all(sh.polygons(steps[:, :, [0, 2]]), grid_size=1)
            barriers = sh.union_all([after[k] for k in ('stairs', 'wall', 'opening')], grid_size=1)
            columns, walls, doors = material_index(master, h, drawing_xy)
            for surface in ('room', 'walkway', 'staff'):
                original, shown = before[surface], after[surface]
                if original.is_empty:
                    continue
                blockers = sh.union_all([barriers, *(after[k] for k in ('room', 'walkway', 'staff')
                                                   if k != surface)], grid_size=1)
                for hole in holes(original):
                    ids = columns.query(hole, predicate='intersects')
                    match = len(ids) == 1 and hole.hausdorff_distance(columns.geometries[ids[0]]) <= 15
                    evidence = 'Matches a structural column on this level.' if match else 'Compact cutout in the floor finish.'
                    state, note = classify(hole, shown, slab, blockers)
                    if state == 'review' and any(len(tree.query(hole, predicate='intersects')) for tree in (walls, doors)):
                        state, note = 'protected', 'The model shows a wall or door here. Keep it clear.'
                    mark(view, key, hole, 'column' if match else 'cutout', state, note,
                         evidence=evidence, finish=surface)
                if surface != 'room':
                    for patch in edge_posts(columns, original, slab):
                        state, note = classify(patch, shown, None, blockers)
                        mark(view, key, patch, 'edge', state, note, evidence='Solid post along a straight floor edge.')
            # Also check the slab boundary. A recess beyond the supported
            # floor needs source confirmation even when it looks like a post.
            walk = sh.union_all([before['walkway'], before['staff']])
            for plate in sh.get_parts(slab):
                for cut in recesses(plate.simplify(8), interiors=True):
                    if cut.kind != 'square' or cut.patch.distance(walk) > 25:
                        continue
                    mark(view, key, cut.patch, 'edge', 'protected',
                         'The slab ends at this rectangular recess. Verify support before extending the floor.')
            if view['items']:
                link_decisions(view, data['rooms'], after['room'])
                view_layers(view, before, after)
            yield key, view


def footprint(values, length=3):
    polys = sh.polygons(np.reshape(values, (-1, length, 2)) * 100)
    return sh.union_all(polys[sh.area(polys) > 0], grid_size=1)


def facilities():
    cells = json.loads((PAGE / 'facility-cells.json').read_bytes())
    for plan in json.loads((PAGE / 'facility-floors.json').read_bytes())['floors']:
        key = plan['id']
        data = cells[key]
        slab = footprint(plan['fill'])
        walls = footprint(plan['walls'], 4)
        steps = footprint(plan['stairs'])
        kept = np.delete(np.reshape(plan['walls'], (-1, 8)), data.get('omitWalls', []), axis=0)
        new_walls = footprint(kept.ravel().tolist() + data['walls'], 4)
        doors = sh.linestrings(np.reshape(plan['doors'] + data['doors'], (-1, 2, 2)) * 100)
        revised = data['steps']
        stair_area = sh.union_all(sh.polygons(np.array(revised['tops'])[:, 1:].reshape((-1, 4, 2))))
        obstacles = sh.union_all([new_walls, stair_area, *sh.buffer(doors, 95)])
        rooms = [as_polygon(c['rings']) for c in data['cells']]
        labels = [[c['number'], *c['at']] for c in data['cells'] if c.get('number')]
        view = centres('Building ' + key[:2] + ' · Floor ' + key[-1], labels)
        for room, cell in zip(rooms, data['cells']):
            for hole in holes(room):
                state, note = classify(hole, room, slab, obstacles)
                mark(view, key, hole, 'cutout', state, note, owner=cell.get('number') or cell['use'].capitalize(), finish='room')
        remaining = np.delete(np.reshape(plan['fill'], (-1, 3, 2)), revised['omit'], axis=0)
        passages = sh.polygons(np.reshape(data['passages'] + revised['fill'], (-1, 3, 2)))
        view_layers(view, dict(walkway=slab, wall=walls, stairs=steps),
                    dict(walkway=sh.union_all([*sh.polygons(remaining * 100), *passages]), room=sh.union_all(rooms),
                         wall=new_walls, stairs=stair_area))
        yield key, view


def plan_surface(values):
    tris = sh.polygons(np.reshape(values, (-1, 3, 3))[:, :, [0, 2]] * 1000)
    return sh.union_all(tris[sh.area(tris) > 0], grid_size=1)


def plans():
    source = json.loads((PRIVATE / 'building-details.json').read_bytes())
    originals = {f['id']: f for b in source['buildings'] for f in b['floors']}
    for building in json.loads(gzip.decompress(DISPLAY.read_bytes()))['buildings']:
        for floor in building['floors']:
            key = floor['id']
            view = centres('Building ' + key[:2] + ' · Floor ' + key[-1],
                           [[r['number'], *r['at']] for r in floor['rooms']])
            walls = plan_surface(floor['walls'])
            rooms = [plan_surface(r['positions']) for r in floor['regions']]
            for room in rooms:
                for hole in holes(room):
                    mark(view, key, hole, 'cutout', 'protected',
                         'The separate drawing has no verified supporting slab. Keep the source cutout.')
            view_layers(view, {}, dict(room=sh.union_all(rooms), wall=walls))
            view['original'] = ''.join(path(pair) for pair in np.reshape(originals[key]['strokes'], (-1, 2, 3))[:, :, [0, 2]])
            yield key, view


def build(master):
    views = {}
    for group in (campus(master), facilities(), plans()):
        for key, view in group:
            print(key, dict(Counter(p['status'] for p in view['items'])))
            if view['items']:
                views[key] = view
    linked = {p['id'] for view in views.values() for p in view['items'] if p.get('accepted')}
    if linked != {OFFICE, LAB}:
        raise ValueError('The two reviewed source footprints changed. Recheck both drawings.')
    return encode_views(views)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--master', type=Path, required=True)
    content = build(read_master(parser.parse_args().master)[1])
    with tempfile.NamedTemporaryFile(dir=PRIVATE, delete=False) as tmp:
        tmp.write(gzip.compress(content, mtime=0))
    Path(tmp.name).replace(PRIVATE / 'surface-review.bin')
