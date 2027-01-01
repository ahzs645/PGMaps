"""Straight cutaway walls at reviewed Building 05 room and corridor joins.

All positions are in the visitor's millimetre grid. Only the display mesh and
its picking ring change. The physical post remains in the routing model.
"""

import numpy as np
import shapely as sh

from room_walls import horizontal


# Room, post centre and radius, and the two ends of the measured corridor
# face. Each run is bounded by its original returns, short of the next door.
JOINS = {
    4400: (
        ('05-223', (42584, -24947), 304, (41279, -25291), (44889, -24272)),
        ('05-219A', (40140, -16290), 304, (42107, -15830), (38866, -16746)),
    ),
    10400: (
        ('05-482', (63647, -305), 355, (65139, 20), (62914, -606)),
    ),
}


def _room_block(faces, rooms, cells, omit, name, centre, radius):
    if name in rooms:
        height, shape = rooms[name]
        top, shade = 0xa1d9bf, 0x89b9a3
    else:
        # 05-482 is a model number on an unnamed visitor block.
        top, shade = 0xc9b9ed, 0xab9eca
        shape, = (rings for _, y, _, colour, rings in cells
                  if y == 600 and colour == top and len(rings) == 1
                  and np.count_nonzero(np.linalg.norm(np.reshape(rings[0], (-1, 2)) - centre, axis=1)
                                      < radius + 20) >= 6)
        height = 600
    ring, = shape
    points = np.reshape(ring, (-1, 2))
    arc = np.linalg.norm(points - centre, axis=1) < radius + 20
    old, new = sh.Polygon(points), sh.Polygon(points[~arc])
    if (height != 600 or arc.sum() != 9 or np.count_nonzero(arc & ~np.roll(arc, 1)) != 1
            or not new.is_valid or not new.buffer(3).covers(old)
            or not 90000 < new.area - old.area < 190000
            or not sh.Point(centre).buffer(radius + 20).covers(new.difference(old.buffer(3)))):
        raise ValueError(f'{name}: recheck the room arc and adjoining wall faces.')

    # The same tint can occur below the room at 25 mm. Retire only the
    # 600 mm block, including its sides, in the shared visitor drawing.
    ids = np.flatnonzero(np.isin(faces[:, 0, 3], [top, shade]) & (faces[:, :, 1].max(axis=1) == height))
    band = old.buffer(14)
    inside = sh.contains_xy(band, faces[ids, :, 0], faces[ids, :, 2])
    block = ids[inside.all(axis=1)]
    caps = faces[block[faces[block, 0, 3] == top]]
    surface = sh.union_all(sh.polygons(caps[:, :, [0, 2]]), grid_size=1)
    if (not surface.buffer(14).covers(old) or not band.covers(surface)
            or set(3 * block).intersection(omit) or not np.any(faces[block, 0, 3] == shade)):
        raise ValueError(f'{name}: the visitor room block is no longer independent.')
    omit.extend((3 * block).tolist())
    shape[0] = points[~arc].ravel().tolist()
    before, = points[~arc & np.roll(arc, -1)]
    after, = points[~arc & np.roll(arc, 1)]
    return new, sh.LineString([before, after]), int(faces[block, :, 1].min()), top, shade


def wall_joins(faces, rooms, cells, omit, height, additions):
    """Replace only wall-mounted posts flanked by two straight wall sections."""
    if height not in JOINS:
        return [], []
    index, = (i for i, row in enumerate(additions) if row[0] == height)
    _, walls, office, stair_edge = additions[index]
    flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
    thresholds = horizontal(flat, 25, [0x9ecbf1])
    blocks, paint = [], []
    for name, centre, radius, a, b in JOINS[height]:
        room, rear, low, top, side = _room_block(faces, rooms, cells, omit, name, centre, radius)
        along = np.subtract(b, a)
        along = along / np.linalg.norm(along)
        outward = np.array([-along[1], along[0]])
        origin = centre + outward * (np.subtract(a, centre) @ outward)
        # Use the straightened room edge as the rear face. Stop at the
        # existing wall ends even when the room continues past a jamb.
        # The 2 mm overlap accommodates independent millimetre rounding.
        back = [rear.interpolate(rear.project(sh.Point(p))).coords[0] - 2 * outward for p in (b, a)]
        join = sh.Polygon([a, b, *back])
        mask = sh.Point(centre).buffer(radius + 90)
        # Where the visitor cut the paint around the post there is no
        # original tint to expand. Extend the blue finish beneath the wall
        # by 20 mm and overlap the matching floor, below the blue threshold.
        span = radius + 100
        fill = sh.Polygon([origin + along * x + outward * y for x, y in (
            (-span, -20), (span, -20), (span, radius + 50), (-span, radius + 50))])
        x, z, u, v = fill.bounds
        near = flat[(flat[:, :, 0].max(1) >= x) & (flat[:, :, 0].min(1) <= u)
                    & (flat[:, :, 2].max(1) >= z) & (flat[:, :, 2].min(1) <= v)]
        if (not horizontal(near, 5, [0xf7f7f5]).covers(fill)
                or not horizontal(near, 25, [0xdcebf2]).buffer(radius + 25).covers(fill)
                or horizontal(near, 25, [0xdfb6bd]).intersects(fill)):
            raise ValueError(f'{name}: recheck floor support and adjacent corridor paint.')
        # A separate support must never be swallowed by the trim. The two
        # level 2 posts are separate caps. 05-482 is part of a single wall.
        parts = sh.get_parts(walls)
        affected = sh.intersects(parts, mask)
        if (affected.sum() != (3 if height == 4400 else 1)
                or not walls.contains(sh.Point(centre)) or not join.is_valid
                or rear.distance(sh.Point(centre)) > 80
                or any(not walls.contains(sh.Point(origin + along * x - outward * 40))
                       for x in (-radius - 150, radius + 150))
                or thresholds.intersects(sh.union_all([mask, join, fill]))):
            raise ValueError(f'{name}: recheck both wall returns and door clearances.')
        merged = sh.union_all([*sh.difference(parts[affected], mask), join], grid_size=1)
        walls = sh.multipolygons([*parts[~affected], *sh.get_parts(merged)])
        if merged.geom_type != 'Polygon' or not walls.is_valid:
            raise ValueError(f'{name}: the wall faces did not join.')
        blocks.append((room, height + 600, height + low, top, side))
        paint.append((fill, height + 26, 0xdcebf2))
    additions[index] = (height, walls, office, stair_edge)
    return blocks, paint
