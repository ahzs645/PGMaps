"""Restore exposed partitions between the visitor's raised room finishes.

The room pass finds *flat rooms*. It cannot find the missing partition
between two raised rooms or the return between a stair door and the slab
edge. Read the registered low cut on each slab after all local repairs.
Coordinates and heights are in millimetres.
"""
import json

import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALL, sections_at
from entrance_surfaces import floor_paths
from floor_tiles import PAGE
from reviewed_joins import APPROVED, PRINTING_CENTRE
from room_master import FLOORS
from room_recesses import material_index
from room_walls import horizontal, polygons


TREADS = [0xbdd5c9, 0xc8ded2, 0xbcd7d0, 0x90b6ae]


def approaches(height):
    """The last indoor leg of the visitor's exterior links is outside the model graph."""
    for name in ('entrances', 'approaches'):
        for entry in json.loads((PAGE / f'{name}.json').read_bytes())['candidates']:
            if 'sill' in entry and round(entry['height'] * 1000) == height:
                points = [[entry['x'], entry['z']], *entry['via'][:entry['sill']]]
                yield sh.LineString(np.array(points) * 1000).buffer(450)


def joint_posts(level, columns, sections):
    # A post can interrupt a partition. Restore its measured contact with
    # the wall, leaving free-standing corridor supports in the floor finish.
    joins = columns.query(sections.geometries, predicate='dwithin', distance=2)[1]
    # Some rooms, including 10-1506, already have a reviewed straight
    # front through the structural post. Keep that whole face intact.
    merged = list(APPROVED.get(level, {}))
    if level == '1':
        merged.append(PRINTING_CENTRE)
    omit = columns.query(sh.points(merged), predicate='intersects')[1] if merged else []
    return columns.geometries[np.setdiff1d(joins, omit)]


def partitions(tops, height, posts, sections, openings, paths):
    """Keep only supported material outside rooms, stairs and every door variant."""
    slab = horizontal(tops, height + 5, [PLATE])
    if slab.is_empty:
        return sh.Polygon()
    dy = tops[:, 0, 1] - height
    colour = tops[:, 0, 3]
    # The thin coping on the west stair sits above the masonry. It
    # still needs the wall between the window piers underneath it.
    high = (dy >= 590) & (dy <= 635) & ~((dy == 625) & (colour == WALL))
    doors = np.isin(colour, [0x9ecbf1, 0x83b9eb]) & (dy >= 0) & (dy <= 635)
    steps = np.isin(colour, TREADS) & (dy > -1500) & (dy < 1800)
    faces = sh.polygons(tops[high | doors | steps][:, :, [0, 2]])
    blocked = sh.union_all([*faces[sh.area(faces) > 0], *openings.geometries, *approaches(height)],
                           grid_size=1)
    # The two Building 10 bridges already replace the masonry with glass.
    glass = horizontal(tops, height + 622, [0x557e8c])
    if not glass.is_empty:
        blocked = blocked.union(glass.buffer(225, join_style='mitre'))
    material = sh.union_all([*sections.geometries, *posts], grid_size=1)
    supported = polygons(sh.intersection(material, slab, grid_size=1))
    clear = polygons(sh.difference(supported, blocked, grid_size=1))
    # Some passages are open in the visitor even though the low cut has
    # a continuous strip. Protect the crossing, including the approach.
    hits = paths.query(clear, predicate='intersects')
    if len(hits):
        lines = paths.geometries[hits]
        # At 10-3076 the path runs along the face of the wall for 15 m.
        # Submillimetre rounding contacts only need the edge trimmed.
        crossing = sh.intersects(lines, clear.buffer(-2))
        reserved = sh.union_all(sh.buffer(lines, np.where(crossing, 450., 10.), quad_segs=6), grid_size=1)
        clear = sh.difference(clear, reserved, grid_size=1)
    # Reject independently rounded slivers along existing room sides.
    keep = [p for p in sh.get_parts(clear) if p.area > 1500 and not p.buffer(-12).is_empty]
    return sh.union_all(keep, grid_size=1).simplify(1)


def lift_glass(master, lid, height, drawing_xy):
    """The atrium elevations show a glazed back opposite each lift entrance."""
    # The west shaft list stops at the two jambs. The low section records
    # the rear panes separately. At the east shaft the glazing is already
    # in the shaft list. Both backs span the void outside the lobby slab.
    cuts = sections_at(master, lid, height, {2188293, 2474384, 2187195}, drawing_xy)
    west = cuts[2188293]
    if not west.convex_hull.buffer(4).covers(cuts[2474384]):
        raise ValueError('Recheck the rear glazing of the west lift.')
    return sh.difference(west.convex_hull, west, grid_size=1), cuts[2187195].convex_hull


def wall_returns(level, master, faces, omit, vertices, order, common, plain, frames, sills,
                 drawing_xy, mesh_writer):
    group = master['floors'][FLOORS.index(level)]
    base = round(group['elevationFeet'] * 304.8)
    visible = np.ptp(faces[:, :, 1], axis=1) == 0
    hidden = np.asarray(omit, dtype=int) // 3
    visible[hidden[hidden < len(faces)]] = False
    visitor = faces[visible].copy()
    visitor[:, :, 1] += base
    detail = np.asarray(vertices)[order[:common] + frames['indices'] + sills].reshape(-1, 3, 4)
    tops = np.vstack([visitor, detail[np.ptp(detail[:, :, 1], axis=1) == 0]])
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    for native in master['nativeLevels']:
        lid = native['id']
        if lid not in group['levelIds']:
            continue
        height = round(native['elevationFeet'] * 304.8)
        paths = floor_paths(master, lid, drawing_xy)
        columns, sections, openings = material_index(master, height, drawing_xy)
        posts = joint_posts(level, columns, sections)
        walls = partitions(tops, height, posts, sections, openings, paths)
        cap(walls, height + 610, WALL)
        edge(walls, height, height + 610, SIDE)
        if height in (1000, 4400, 7400, 10400):
            for pane in lift_glass(master, lid, height, drawing_xy):
                if len(paths.query(pane, predicate='intersects')):
                    raise ValueError('Recheck the Building 10 lift approaches.')
                cap(pane, height + 622, 0x557e8c)
                edge(pane, height, height + 622, 0x8bbac7)
    order[common:common] = extra
    return list(points), order, common + len(extra), plain + len(extra)
