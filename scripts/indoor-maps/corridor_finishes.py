"""Carry walking colours across exposed strips of plate to the indicated room fronts.

Coordinates and levels are millimetres. These additions are visible paint only.
Keep the original navigation mesh, picking rings, room partitions and thresholds.
"""
import numpy as np
import shapely as sh

from room_walls import horizontal, polygons


WALK = (0xdcebf2, 0xdfb6bd)
DOOR = 0x9ecbf1
SHADE = 0x84abcb
# Measured 120, 130, 150 and 190 mm partitions plus the door reveals.
MAX_GAP = 220
# Deep reveals at the WC bank in 08 and the PT lab in 10 are 468 and
# 684 mm. Require a matching length of parallel frontage at these depths.
DEEP_REVEAL = 700


def segments(area):
    """Orient every normal towards the outside, including around holes."""
    rings = sh.get_rings(sh.get_parts(sh.orient_polygons(area.simplify(3))))
    points, ring = sh.get_coordinates(rings, return_index=True)
    start, end = points[:-1], points[1:]
    # The jamb beside 05-413 has just 24 mm of frontage.
    lines = (ring[:-1] == ring[1:]) & (np.linalg.norm(end - start, axis=1) >= 18)
    return np.stack([start[lines], end[lines]], axis=1)


def facing_strips(walk, fronts, limit=MAX_GAP):
    """Bridge only close, parallel, opposing intervals. Preserve free edges."""
    a, b = segments(walk), segments(fronts)
    i, j = sh.STRtree(sh.linestrings(b)).query(sh.linestrings(a), predicate='dwithin', distance=limit)
    if not len(i):
        return []
    origin, end = a[i].transpose(1, 0, 2)
    first, last = b[j].transpose(1, 0, 2)
    span = np.linalg.norm(end - origin, axis=1)
    along = (end - origin) / span[:, None]
    normal = along[:, [1, 0]] * [1, -1]

    def project(vec, axis):
        return np.sum(vec * axis, axis=1)

    start, stop = project(last - origin, along), project(first - origin, along)
    lo, hi = np.maximum(0, start), np.minimum(span, stop)
    d0, d1 = project(first - origin, normal), project(last - origin, normal)
    width = (d0 + d1) / 2
    # The two faces beside 08-119 diverge by 8 mm per metre. Bound
    # both ends of the gap even on long, slightly skewed runs.
    ok = ((hi - lo >= 16) & (width > 3) & (np.minimum(d0, d1) >= 0) & (np.maximum(d0, d1) <= limit)
          & ((width <= MAX_GAP) | (hi - lo >= width - 5))
          & (abs(d0 - d1) <= 4 + np.linalg.norm(last - first, axis=1) * 0.01))
    # Continue up to one partition thickness along each front. This covers
    # T joints, where the two room edges stop on either side of a divider.
    # Stop where the room AND floor segment both end, e.g. at a door
    # reveal. Continuing its deeper strip would leave a tab at the jamb.
    extension = np.minimum(width, MAX_GAP)
    lo = np.maximum(lo - extension, np.minimum(0, start))
    hi = np.minimum(hi + extension, np.maximum(span, stop))
    p = origin + lo[:, None] * along
    q = origin + hi[:, None] * along
    slope = (d0 - d1) / np.maximum(1, stop - start)
    # The final intersection trims the 2 mm allowance for tile rounding.
    left = p + normal * (d1 + (lo - start) * slope + 2)[:, None]
    right = q + normal * (d1 + (hi - start) * slope + 2)[:, None]
    return sh.polygons(np.stack([p, q, right, left], axis=1)[ok])


def threshold_faces(faces):
    """A visitor threshold has two caps and four sides in a single run."""
    ids = np.flatnonzero(np.isin(faces[:, 0, 3], [DOOR, SHADE]))
    if len(ids) % 12:
        raise ValueError('Incomplete visitor threshold.')
    ids = ids.reshape(-1, 12)
    if not (np.diff(ids, axis=1) == 1).all() or not (faces[ids, 0, 3] == [DOOR] * 4 + [SHADE] * 8).all():
        raise ValueError('Recheck the visitor threshold order.')
    return ids


def room_doors(faces, doors, walks, rooms, floor, support, obstacles, display=None, elevation=None, bare=None):
    """Match rooms by the registered connection, falling back to two known
    surfaces with at least one raised room. Preserve circulation doors.
    """
    if not len(doors):
        return {colour: [] for colour in walks}, []
    top = faces[doors[:, 2:4]][:, :, :, [0, 2]]
    corners = np.concatenate([top[:, 0], top[:, 1, 1:2]], axis=1)
    spans = np.linalg.norm(corners[:, 1:] - corners[:, :-1], axis=2)
    corners[spans[:, 0] < spans[:, 1]] = np.roll(corners[spans[:, 0] < spans[:, 1]], -1, axis=1)
    plates = sh.polygons(corners)
    # A jamb can meet a perpendicular partition before the plate ends
    # (07-728, 07-714). Test the central 86% of each long edge against
    # its finish and keep the wall/obstacle test on the entire plate.
    ends = corners.reshape(-1, 2, 2)
    lines = sh.linestrings(.93 * ends + .07 * ends[:, ::-1])

    def edges(surface):
        # The room rings and threshold vertices were rounded independently.
        region = surface.buffer(5)
        sh.prepare(region)
        return sh.covers(region, lines).reshape(-1, 2)

    safe = sh.covers(support, plates) & ~sh.dwithin(obstacles, plates, 3)
    across = edges(rooms)[:, ::-1]
    omit = across.all(axis=1) | (edges(floor) & across).any(axis=1)
    # Room-to-room and room-to-neutral openings retain the plate's own
    # neutral finish. Carry the hall colour under each matching hall door.
    matches = {}
    for colour, walk in walks.items():
        match = (edges(walk) & across).any(axis=1)
        matches[colour] = match
        omit |= match
    optional = safe & omit
    if display is not None:
        optional = display.level(elevation, doors, corners, plates, optional, support, obstacles, rooms, bare)
    under = {colour: plates[optional & match] for colour, match in matches.items()}
    return under, (3 * doors[optional].ravel()).tolist()


def repeated_posts(neutral, walk):
    """Find the boxed posts drawn as wall islands rather than model columns.

    The Building 07 drawing has 600 mm boxes (510 mm against the facade),
    a 100 mm perimeter and 5 m bays. Require a matching neighbour on the
    same grid. A small isolated patch of unlabelled floor is not evidence.
    """
    boxes = []
    for part in sh.get_parts(neutral):
        if not 285000 <= part.area <= 375000 or not 90 <= part.distance(walk) <= 105:
            continue
        rect = part.minimum_rotated_rectangle
        sides = np.linalg.norm(np.diff(sh.get_coordinates(rect), axis=0), axis=1)
        if part.area >= .96 * rect.area and 490 <= min(sides) and 580 <= max(sides) <= 616:
            boxes.append(rect)
    if not boxes:
        return
    centres = sh.centroid(boxes)
    index = sh.STRtree(centres)
    for p, centre in zip(boxes, centres):
        for i in index.query(centre, predicate='dwithin', distance=5030):
            distance = centre.distance(centres[i])
            if distance < 4970:
                continue
            direction = (sh.get_coordinates(centres[i]) - sh.get_coordinates(centre))[0] / distance
            sides = np.diff(sh.get_coordinates(p), axis=0)
            if max(abs(sides @ direction) / np.linalg.norm(sides, axis=1)) > .999:
                yield p.buffer(103, join_style='mitre')
                break


def boxed_holes(walk, neutral, below):
    """The 07 washrooms and library use 710 and 1000 mm column casings.

    Require both the inset neutral finish and a matching structural bay.
    The 03 casings have split centres. A post immediately below the same
    centre also confirms a casing. All paint is clipped to the current slab.
    """
    boxes = []
    for ring in (r for part in sh.get_parts(walk) for r in part.interiors):
        hole = sh.Polygon(ring)
        if not 490000 <= hole.area <= 1070000:
            continue
        rect = hole.minimum_rotated_rectangle
        sides = np.diff(sh.get_coordinates(rect), axis=0)
        lengths = np.linalg.norm(sides, axis=1)
        if hole.area < .97 * rect.area or max(lengths) > 1.08 * min(lengths):
            continue
        fraction = hole.intersection(neutral).area / hole.area
        if below is not None and 750 <= min(lengths) and max(lengths) <= 1050:
            ids = below.query(hole, predicate='intersects')
            if len(ids) == 1:
                post = below.geometries[ids[0]]
                if hole.covers(post) and post.centroid.distance(hole.centroid) <= 100:
                    yield hole
                    continue
        if 705 <= min(lengths) and max(lengths) <= 715 and .50 <= fraction <= .54:
            pitch = (6000, 8000)
        elif 980 <= min(lengths) and max(lengths) <= 1050 and .78 <= fraction <= .84:
            pitch = (9000,)
        else:
            continue
        boxes.append((hole, sides / lengths[:, None], pitch))
    for hole, axes, pitch in boxes:
        for other, _, spacing in boxes:
            if pitch != spacing or other is hole:
                continue
            delta = (sh.get_coordinates(hole.centroid) - sh.get_coordinates(other.centroid))[0]
            if min(abs(axes @ delta)) <= 60 and any(abs(np.linalg.norm(delta) - d) <= 60 for d in pitch):
                yield hole
                break


def edge_posts(columns, walk, slab):
    """Match a circular support cut into a straight slab edge.

    Only tint the solid part within the line of the two neighbouring
    edges. Do not extend the walkway across the open side of the post.
    """
    if columns is None:
        return
    for i in columns.query(walk, predicate='dwithin', distance=20):
        post = columns.geometries[i]
        if not 180000 <= post.area <= 430000 or post.length ** 2 > 13 * post.area:
            continue
        if slab.covers(post.centroid) or post.intersection(slab).area > .1 * post.area:
            continue
        centre = post.centroid
        sample = walk.intersection(centre.buffer(1100).difference(centre.buffer(550)))
        chord = sample.convex_hull
        if chord.area and chord.boundary.intersection(post).length >= 400:
            yield post.intersection(chord)


def post_finishes(columns, elevation, neutral, walk, wall, below):
    if columns is not None:
        for i in columns.query(walk, predicate='dwithin', distance=155):
            p = columns.geometries[i]
            # The post at the Plinth Lab wraps two 150 mm reveals.
            corner = elevation == 1000 and p.distance(sh.Point(-5450, -165000)) < 300
            if 10000 < p.area <= 1250000 and (corner or p.distance(walk) <= 4):
                yield p.buffer(152 if corner else 4, join_style='mitre')
                # Short reveals between a clipped post and a parallel wall
                # can leave a white sliver even after covering the post.
                if p.distance(wall) <= MAX_GAP:
                    near = p.buffer(MAX_GAP)
                    yield near.intersection(wall.intersection(near).buffer(MAX_GAP))
        # At 05-243 the column sits inside a second, neutral casing. Require
        # the actual section to match its inner ring, not just its centre.
        for patch in sh.get_parts(neutral):
            if len(patch.interiors) != 1 or patch.distance(walk) > 50:
                continue
            inner = sh.Polygon(patch.interiors[0])
            outer = sh.Polygon(patch.exterior)
            if outer.area > 1000000 or outer.minimum_rotated_rectangle.area > 1.05 * outer.area:
                continue
            matches = columns.query(inner, predicate='intersects')
            if len(matches) == 1 and inner.hausdorff_distance(columns.geometries[matches[0]]) <= 3:
                yield outer.buffer(52, join_style='mitre')
    yield from repeated_posts(neutral, walk)
    yield from boxed_holes(walk, neutral, below)
    # Two end boxes where the 5 m spacing breaks at the 07-168 return.
    if elevation == 0:
        for centre in [(-2819, -11113), (-2602, -10365)]:
            for box in sh.get_parts(neutral):
                if (290000 < box.area < 520000 and box.centroid.distance(sh.Point(centre)) < 3
                        and 90 <= box.distance(walk) <= 105):
                    yield box.buffer(103, join_style='mitre')


def corridor_finishes(faces, rooms, cells, omit, height, walls, hall=None, vestibules=(), posts=None, display=None):
    """Return (extra floor caps, optional room-door offsets) for the shared pass."""
    base = -1000 if height == 1000 else height
    keep = np.ones(len(faces), bool)
    retired = np.asarray(omit, dtype=int) // 3
    keep[retired[retired < len(faces)]] = False
    flat = faces[keep & (np.ptp(faces[:, :, 1], axis=1) == 0)]
    levels = np.unique(flat[np.isin(flat[:, 0, 3], WALK), 0, 1])
    door_ids = threshold_faces(faces)
    outlines = [value[:2] for value in rooms.values()] + [(h, r) for _, h, _, _, r in cells]
    caps, optional = [], []
    for y in levels:
        local = int(y) - 25
        slab = horizontal(flat, local + 5, [0xf7f7f5])
        if slab.is_empty:
            continue
        tops = []
        for level, rings in outlines:
            if level == local + 600:
                outer, *holes = [np.reshape(r, (-1, 2)) for r in rings]
                tops.append(sh.Polygon(outer, holes))
        raised = sh.union_all(tops, grid_size=1)
        wall = sh.union_all([horizontal(flat, local + 610, [0xdeded9]),
                             *(shape for h, shape in walls if h == base + local)], grid_size=1)
        fronts = sh.union_all([wall, raised], grid_size=1)
        entries = sh.union_all([shape for h, shape in vestibules if h == y], grid_size=1)
        stairs = faces[np.isin(faces[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9, 0xd3d6d4])
                       & (faces[:, :, 1].max(axis=1) >= local)
                       & (faces[:, :, 1].min(axis=1) <= local + 610)]
        footprints = sh.polygons(stairs[:, :, [0, 2]])
        stops = sh.union_all([wall, *footprints[sh.area(footprints) > 0]], grid_size=1)
        walks = {colour: horizontal(flat, y, [colour]) for colour in WALK}
        if hall is not None and base + y == 25:
            walks[WALK[1]] = sh.union(walks[WALK[1]], hall, grid_size=1)
        # Exclude stair footprints, occupied rooms, original tints, the opposite
        # corridor colour and every slab aperture. Thresholds sit above the fill.
        finishes = flat[~np.isin(flat[:, 0, 3], [*WALK, DOOR, 0xf7f7f5])]
        occupied = sh.union_all([stops, raised, horizontal(finishes, y), *walks.values()], grid_size=1)
        bare = sh.difference(slab, occupied, grid_size=1)
        sh.prepare(slab)
        sh.prepare(stops)
        doors = door_ids[(faces[door_ids[:, 2], 0, 1] == y) & keep[door_ids].all(axis=1)]
        elevation = base + local
        columns = posts(elevation) if posts is not None else None
        below = posts(1000) if posts is not None and elevation == 4400 else None
        neutral = horizontal(flat, y, [0xf7f7f5])
        under, offsets = room_doors(faces, doors, walks, raised, neutral, slab, stops, display, elevation, bare)
        optional.extend(offsets)
        for colour, walk in walks.items():
            if walk.is_empty:
                continue
            plates = under[colour]
            strips = list(facing_strips(walk, fronts, DEEP_REVEAL))
            if not entries.is_empty:
                strips.extend(facing_strips(walk, entries, DEEP_REVEAL))
            strips.extend(post_finishes(columns, elevation, neutral, walk, wall, below))
            for edge in edge_posts(columns, walk, slab):
                # Native column sections are solid even where the slab
                # ends against them. Keep all other exclusions in force.
                for patch in sh.get_parts(edge.difference(occupied.union(slab))):
                    if patch.area > 100:
                        caps.append((patch.simplify(1), base + local + 26, colour))
                strips.append(edge)
            if not len(strips) and not len(plates):
                continue
            # Intersections on the mm grid can leave lines between adjacent
            # plate triangles. Pass only polygonal parts to the next overlay.
            candidates = sh.union_all([*strips, *plates], grid_size=1)
            paint = sh.intersection(polygons(bare), candidates, grid_size=1)
            # A stepped corridor can leave a small tab between a new
            # strip and the next original edge (08-130). Close just that
            # interval, once, under the ordinary partition-width limit.
            returns = facing_strips(walk, polygons(paint))
            if len(returns):
                candidates = sh.union_all([candidates, *returns], grid_size=1)
                paint = sh.intersection(polygons(bare), candidates, grid_size=1)
            for patch in sh.get_parts(paint):
                if patch.area > 100 and patch.distance(walk) <= 2:
                    # Clipping against every source triangle introduces
                    # collinear vertices. Keep bends down to the mm grid.
                    caps.append((patch.simplify(1), base + local + 26, colour))
            if colour == WALK[0] and not walks[WALK[1]].is_empty:
                bare = sh.difference(bare, polygons(paint), grid_size=1)
    return caps, sorted(set(optional))
