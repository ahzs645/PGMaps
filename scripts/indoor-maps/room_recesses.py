"""Find candidate recesses and distinguish paired partition posts from ambiguous returns.

Plan view in visitor millimetres. Never infer a doorway, change routing or take
a single indentation as evidence that the space behind it is free.
"""
from dataclasses import dataclass

import numpy as np
import shapely as sh

from room_master import projector


@dataclass
class Recess:
    corner: tuple
    radius: int
    kind: str
    chord: object
    patch: object


def recesses(polygon, *, interiors=False):
    """Find short concave runs whose two flanks continue along the same line."""
    oriented = sh.orient_polygons(polygon)
    yield from ring_recesses(polygon, oriented.exterior)
    if interiors:
        for ring in oriented.interiors:
            yield from ring_recesses(polygon, ring)


def ring_recesses(polygon, ring):
    q = np.array(ring.coords[:-1])
    length = np.linalg.norm(np.roll(q, -1, axis=0) - q, axis=1)
    starts = np.flatnonzero(np.roll(length, 1) >= 330)
    for i in starts:
        for count in range(4, min(len(q) - 1, 23)):
            j = (i + count - 1) % len(q)
            if length[j] < 330:
                continue
            if count > 4 and length[j - 1] > 355:
                break
            pts = q[np.arange(i, i + count) % len(q)]
            span = pts[-1] - pts[0]
            width = np.linalg.norm(span)
            if not 170 <= width <= 1380:
                continue
            along = span / width
            a = (q[i] - q[i-1]) / length[i-1]
            b = (q[(j+1) % len(q)] - q[j]) / length[j]
            if min(a @ along, b @ along) < .995 or abs(span @ [a[1], -a[0]]) > 18:
                continue
            relative = pts - pts[0]
            depth = relative[1:-1] @ [-along[1], along[0]]
            if min(depth) < 5 or max(depth) > 700:
                continue
            if count == 4:
                if (min(depth) < 90 or np.ptp(depth) > 16
                        or max(abs(relative[1] @ along), abs((pts[-2] - pts[-1]) @ along)) > 16):
                    continue
                origin, kind = pts.mean(0), 'square'
            else:
                if length[np.arange(i, i + count - 1) % len(q)].max() > 355:
                    continue
                fit, _, rank, _ = np.linalg.lstsq(np.column_stack([2 * relative, np.ones(count)]),
                                                  (relative ** 2).sum(1), rcond=None)
                origin, kind = pts[0] + fit[:2], 'round'
                if rank < 3:
                    continue
            radii = np.linalg.norm(pts - origin, axis=1)
            radius = round(radii.mean())
            if not 120 <= radius <= 800 or max(abs(radii - radius)) > 10:
                continue
            patch = sh.Polygon(pts)
            if not patch.is_valid or patch.area < 11000 or polygon.intersection(patch).area > 1:
                continue
            centre = tuple(map(round, origin))
            yield Recess(centre, radius, kind, sh.LineString([pts[0], pts[-1]]), patch)
            break


def partition_scan(entries, obstacles):
    """Classify the openings on one plane, with a veto for non-room features."""
    shapes = []
    owners = []
    for name, shape in entries:
        if shape.is_valid:
            owners.append(name)
            shapes.append(shape)
    index = sh.STRtree(shapes)
    runs = [(i, item) for i, shape in enumerate(shapes) for item in recesses(shape)]
    centres = [sh.Point(item.corner) for _, item in runs]
    nearby = sh.STRtree(centres)
    for k, (i, item) in enumerate(runs):
        matches = sorted(nearby.query(centres[k], predicate='dwithin', distance=12))
        if matches[0] != k:
            continue
        rooms = [owners[runs[n][0]] for n in matches]
        footprint = centres[k].buffer(item.radius + 20)
        if len(matches) != 2 or item.kind != 'round':
            reason = 'Check the opposite face'
        elif len(obstacles.query(footprint, predicate='intersects')):
            reason = 'Near a door, stair, wall or corridor'
        elif set(index.query(footprint, predicate='intersects')) != {runs[n][0] for n in matches}:
            reason = 'More than two adjoining rooms'
        else:
            j, other = runs[matches[1]]
            width = item.chord.distance(other.chord)
            if (i == j or other.kind != 'round' or abs(item.radius - other.radius) > 6
                    or not 90 <= width <= 205 or item.chord.hausdorff_distance(other.chord) > width + 25
                    or item.patch.distance(other.patch) < width - 1
                    or item.patch.intersects(shapes[j]) or other.patch.intersects(shapes[i])):
                reason = 'Different profiles or partition widths'
            else:
                reason = None
        yield item, rooms, reason


def material_index(master, elevation, drawing_xy, *, columns_only=False, group_column_parts=False):
    """Project the native low cut onto this exact visitor plane, including its geographic round trip."""
    alignment = master['alignment']
    local = projector(alignment)

    def project(rings):
        shape = local({'ringsFeet': rings})
        return sh.transform(shape, lambda p: drawing_xy(p, alignment)).buffer(0)

    levels = {v['id']: v['elevationFeet'] for v in master['nativeLevels']
              if round(v['elevationFeet'] * 304.8) == elevation}
    material = {'column': []} if columns_only else {'column': [], 'wall': []}
    for source in ('nativeMaterialSections', 'nativeMaterialSectionSupplement'):
        for cut in master[source]['levels']:
            low = levels.get(cut['levelId'])
            if low is None or abs(cut['cutElevationFeet'] - low - .1) > .001:
                continue
            for part in cut['sections']:
                kind = part['kind']
                if kind in material and (part['topElevationFeet'] - low) * 304.8 >= 610:
                    parts = [project(rings) for rings in part['partsFeet']]
                    if group_column_parts and kind == 'column' and len(parts) > 1:
                        # One physical post can be split by a wall at the cut plane.
                        material[kind].append(sh.union_all(parts, grid_size=1))
                    else:
                        material[kind].extend(parts)
    if columns_only:
        return sh.STRtree(material['column'])
    doors = [project([d['footprintFeet']]) for d in master['doors']
             if d['levelId'] in levels and d.get('footprintFeet')]
    return sh.STRtree(material['column']), sh.STRtree(material['wall']), sh.STRtree(doors)


def embedded_column(item, columns, walls, doors):
    """Require one physical section to account for the entire notch and a partition on both flanks."""
    if len(doors.query(item.patch, predicate='dwithin', distance=250)):
        return 'Near a model door'
    ids = columns.query(item.patch, predicate='intersects')
    if len(ids) != 1 or not columns.geometries[ids[0]].buffer(5).covers(item.patch):
        return 'No single column matches the recess'
    if any(not len(walls.query(sh.Point(p), predicate='dwithin', distance=50)) for p in item.chord.coords):
        return 'Column without two matching wall returns'
    return None


def room_faces(faces, elevations, y, outline):
    # The pick rings are simplified to 12 mm. Match top and sides within
    # rounding tolerance. A close second wall can also be inside this band.
    band = outline.buffer(13)
    sh.prepare(band)
    ids = np.flatnonzero(elevations == y)
    return ids[sh.contains_xy(band, faces[ids, :, 0], faces[ids, :, 2]).all(axis=1)]


def scan_level(faces, rooms, cells, omit, walls, base, master=None, drawing_xy=None):
    """A pair or a model-confirmed embedded post needs continuous floor support."""
    groups = {}
    entries = [(name, *v[:2]) for name, v in rooms.items()]
    entries.extend((f'cell-{i}', h, rings) for i, (_, h, _, _, rings) in enumerate(cells))
    for name, y, rings in entries:
        if y % 1000 == 600:
            outer, *holes = [np.reshape(r, (-1, 2)) for r in rings]
            groups.setdefault(y, []).append((name, sh.Polygon(outer, holes)))

    keep = np.ones(len(faces), bool)
    elevations = faces[:, :, 1].max(axis=1)
    retired = np.asarray(omit, dtype=int) // 3
    keep[retired[retired < len(keep)]] = False
    for y, group in groups.items():
        # Only horizontal footprints are relevant here. Use a spatial
        # index so checking one post doesn't require a full campus union.
        low = y - 600
        active = keep & (elevations >= low) & (faces[:, :, 1].min(1) <= y + 10)
        selected = faces[active]
        plates = (selected[:, 0, 3] == 0xf7f7f5) & (selected[:, :, 1] == low + 5).all(1)
        stopped = np.isin(selected[:, 0, 3], [0xdeded9, 0x9ecbf1, 0xdcebf2, 0xdfb6bd, 0xbdd5c9,
                                               0xc8ded2, 0xa8bbb1, 0x9fb3a9, 0xd3d6d4])
        solid = sh.polygons(selected[stopped][:, :, [0, 2]])
        obstacles = sh.STRtree([*solid[sh.area(solid) > 0], *(g for h, g in walls if h == base + low)])
        slabs = sh.STRtree(sh.polygons(selected[plates][:, :, [0, 2]]))
        index = sh.STRtree([shape for _, shape in group])
        materials = None
        for item, names, reason in partition_scan(group, obstacles):
            footprint = sh.Point(item.corner).buffer(item.radius + 20)
            if len(names) == 1:
                # Only the room finish inside the post is extended. Preserve
                # the far side, all neighbouring rooms and every visible wall.
                footprint = item.patch.buffer(20)
                adjacent = index.query(footprint, predicate='intersects')
                if len(obstacles.query(footprint, predicate='intersects')):
                    reason = 'Near a door, stair, wall or corridor'
                elif len(adjacent) != 1 or group[adjacent[0]][0] != names[0]:
                    reason = 'Another room touches the recess'
                elif master is not None:
                    if materials is None:
                        materials = material_index(master, base + low, drawing_xy)
                    reason = embedded_column(item, *materials)
                    if not reason:
                        block = faces[room_faces(faces, elevations, y, group[adjacent[0]][1])]
                        if len(set(zip(block[:, 0, 3], block[:, :, 1].min(1)))) != 2:
                            reason = 'Cannot separate the room mesh from neighbouring faces'
            if not reason:
                support = sh.union_all(slabs.geometries.take(slabs.query(footprint)), grid_size=1)
                if not support.covers(footprint):
                    reason = 'Incomplete floor support'
            yield item, names, reason
