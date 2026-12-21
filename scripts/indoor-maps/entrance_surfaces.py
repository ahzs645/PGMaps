"""Complete the registered entrance geometry on each visitor slab (millimetres)."""
import numpy as np
import shapely as sh

from circulation_surfaces import sections_at, WALL, SIDE
from corridor_finishes import threshold_faces
from room_master import FLOORS, projector
from room_recesses import material_index
from room_walls import horizontal, polygons, replaced_faces
from stair_walls import stair_enclosure, stair_walls
from vestibules import DESTINATIONS, joined_shape, polygon, shared_door


# The conference shaft changes shape and facing between floors. Only the
# sections at that stop belong to its enclosure.
CONFERENCE = {
    0: {1741099, 1741269, 1741511, 1741580, 1741648, 1741869},
    4400: {1327968, 1333415, 1333486, 1779068, 1779069, 1779070},
    9100: {1778957, 1779068, 1779069, 1779070, 1779227, 1779363, 1779600},
}


def plan_line(points, align, drawing_xy):
    a = align['rotationRadians']
    xy = np.asarray(points)[:, :2] - align['originFeet'][:2]
    rot = np.array([[np.cos(a), -np.sin(a)], [-np.sin(a), -np.cos(a)]])
    return sh.LineString(drawing_xy(xy @ rot * align['horizontalMetresPerFoot'] * 1000, align))


def floor_paths(master, lid, drawing_xy):
    nodes = {n['id']: n['pointFeet'] for n in master['nodes'] if n['levelId'] == lid}
    paths = []
    for edge in master['edges']:
        start, end = edge['from'], edge['to']
        if start in nodes and end in nodes:
            points = edge.get('pointsFeet', [])
            if len(points) < 2:
                points = [nodes[start], nodes[end]]
            paths.append(plan_line(points, master['alignment'], drawing_xy))
    return sh.STRtree(paths)


def shafts(master, lid, height, drawing_xy):
    """Use the physical lobby elevation. At 04 the first stop is on the +1 m slab."""
    align = master['alignment']
    nodes = {n['id']: n['pointFeet'] for n in master['nodes']}
    for lift in master['connectors']:
        if lift['kind'] != 'elevator' or lift['id'] == 'unbc-03-lift':
            continue  # Lift 03 and its adjoining return are built together in low_sections.
        for entry in lift['entrances']:
            lobby = nodes[entry['nodeId']]
            if round(lobby[2] * 304.8) != height:
                continue
            shaft = lift['reviewedShaft']
            keys = set(shaft['wallElementIds'])
            if lift['id'] == 'unbc-agora-conference-lift':
                keys = keys.intersection(CONFERENCE[height])
                if keys != CONFERENCE[height]:
                    raise ValueError('Recheck the split conference centre shaft.')
            cuts = sections_at(master, lid, height, keys, drawing_xy)
            # The last return continues past the shaft to the stair. Stop
            # at the far jamb instead of importing a second room's wall.
            if 1779600 in cuts:
                limits = sh.union_all([s for k, s in cuts.items() if k != 1779600]).envelope
                cuts[1779600] = cuts[1779600].intersection(limits)
            walls = sh.union_all(list(cuts.values()), grid_size=1)
            approach = plan_line([lobby[:2], shaft['pointFeet'][:2]], align, drawing_xy)
            if walls.distance(approach) < 430 or not 900000 < walls.area < 4300000:
                raise ValueError(f"Recheck the lobby opening for {lift['id']} at {height}.")
            yield walls


def post_outline(post, door, paths):
    """Use a simple solid on the map. Keep the measured cuts in the routing model."""
    box = post.minimum_rotated_rectangle
    if post.area >= .9 * box.area:
        # Keep rectangular posts aligned to their own faces, including
        # paired sections with slightly different offsets in Building 10.
        if len(post.exterior.coords) == 5 or len(paths.query(box, predicate='intersects')):
            return post
        return sh.transform(box, np.rint)
    if not .72 * box.area <= post.area <= .84 * box.area:
        return post

    # Align round posts with the doorway. Use the smaller square only
    # where a full-width corner reaches a walk, as beside 07-224.
    edges = np.diff(door.exterior.coords, axis=0)
    axis = edges[np.linalg.norm(edges, axis=1).argmax()]
    u, v = axis / np.linalg.norm(axis)
    axes = np.array([[u, v], [-v, u]])
    xy = sh.get_coordinates(post) @ axes.T
    low, high = xy.min(0), xy.max(0)
    width, depth = high - low
    if min(width, depth) < .9 * max(width, depth):
        return post
    centre = (low + high) / 2
    corners = np.array([[-1, -1], [-1, 1], [1, 1], [1, -1]])
    for scale in (1, .85):
        half = (high - low) * scale / 2
        shape = sh.Polygon(np.rint((centre + half * corners) @ axes))
        if not len(paths.query(shape, predicate='dwithin', distance=10)):
            return shape
    return post


def corridor_posts(columns, walls, openings, support, paths):
    """Rejoin split column sections only where wall material fills the gap."""
    indices = columns.query(openings.geometries, predicate='dwithin', distance=150)[1]
    profiles = []
    for i in np.unique(indices):
        post = columns.geometries[i]
        if not support.covers(post):
            continue
        hull = post.convex_hull
        # A single, nearly rectangular cut may have small bevels on its
        # corners. For split sections, verify the intervening material.
        if post.geom_type != 'Polygon' or post.area < .98 * hull.area:
            gap = hull.difference(post)
            nearby = walls.geometries[walls.query(gap, predicate='intersects')]
            if gap.difference(sh.union_all(nearby).buffer(2)).area > 100:
                yield post
                continue
        profiles.append(hull)

    # Overlapping source records describe the same support. The usual
    # door, room and stair exclusions apply after the simplification.
    for post in sh.get_parts(sh.union_all(profiles, grid_size=1)):
        door = openings.geometries[openings.nearest(post)]
        # Round coordinates only. A fixed GEOS precision model would also
        # snap the wall and door overlays when testing narrow returns below.
        shape = post_outline(post, door, paths)
        if support.covers(shape) and not len(paths.query(shape, predicate='intersects')):
            yield shape
        else:
            yield post


def paired_entries(faces, plates, rooms, y, walls, doors, frames):
    """Retain the outer returns when joining a lab or theatre to its vestibule."""
    for name, parent in DESTINATIONS.items():
        if parent == '09-200' or rooms[name][0] != y:
            continue  # The 09-200 booth and its two entrances have a dedicated cut.
        shape = polygon(rooms[name][1])
        _, span = shared_door(faces, plates, rooms, name, parent, y, shape, 575)
        joined = joined_shape(faces, plates, rooms, name, y, shape)
        centres = faces[plates[:, 2:4]][:, :, :, [0, 2]].mean((1, 2))
        i, = np.flatnonzero((faces[plates[:, 2], 0, 1] == y)
                            & (np.linalg.norm(centres - span.centroid.coords[0], axis=1) < 4))
        promote = set((3 * plates[i]).tolist())
        if not promote.issubset(doors):
            raise ValueError(f'Recheck the inner door at {name}.')
        doors[:] = [offset for offset in doors if offset not in promote]
        frames['offsets'].extend(sorted(promote))
        zone = shape.buffer(310, join_style='mitre')
        cuts = walls.geometries[walls.query(zone, predicate='intersects')]
        perimeter = sh.intersection(sh.union_all(cuts, grid_size=1), zone, grid_size=1)
        yield perimeter.difference(joined), joined.difference(shape), span


def bridge_door(master, detail, faces, frames, drawing_xy):
    """05-300 / 05-306. The two 25 mm slots in the deep return are one glazed door."""
    door, = [d for d in master['doors'] if d['nativeElementId'] == 1908600 and d['state'] == 'connected']
    align = master['alignment']
    opening = projector(align)({'ringsFeet': [door['footprintFeet']]})
    span = sh.transform(opening, lambda xy: drawing_xy(xy, align))
    plates = threshold_faces(faces)
    centres = faces[plates[:, 2:4]][:, :, :, [0, 2]].mean((1, 2))
    i, = np.flatnonzero(np.linalg.norm(centres - span.centroid.coords[0], axis=1) < 4)
    frames['offsets'].extend((3 * plates[i]).tolist())
    # Replace just the isolated wall component. Keep its neighbouring
    # rooms, the original flat sill and all the other mesh variants.
    x, y, z, c = detail.transpose(2, 0, 1)
    replace = ((x > 49100) & (x < 49904) & (z > 14440) & (z < 16490)
               & np.isin(y, [7400, 8010]) & np.isin(c, [WALL, SIDE])).all(axis=1)
    cap = horizontal(detail[replace & (y == 8010).all(axis=1)], 8010)
    if (cap.geom_type != 'Polygon' or len(cap.interiors) != 2 or not sh.Polygon(cap.exterior).covers(span)
            or door['hostWallNativeElementId'] != 1908594):
        raise ValueError('Recheck the library bridge jambs.')
    a, b, c, d = np.array(span.exterior.coords[:4])
    axis = sh.LineString([(a + d) / 2, (b + c) / 2])
    if not 900 < axis.length < 920:
        raise ValueError('Recheck the library bridge clear width.')
    # Complete the casing around the post at the north end. Both returns
    # terminate against the casing, leaving no passage behind the post.
    casing = {1908211, 1908261, 1908306, 1908347, 1908386, 1908427}
    cuts = sections_at(master, 400176, 7400, casing | {1908594, 2437626}, drawing_xy)
    box = sh.union_all([cuts[k] for k in sorted(casing)]).convex_hull
    if not box.covers(cuts[2437626]) or not 900000 < box.area < 1100000:
        raise ValueError('Recheck the boxed post beside 05-306.')
    adjacent = horizontal(detail[~replace & (y == 8010).all(axis=1)], 8010, [WALL])
    wall = sh.union_all([box, sh.Polygon(cap.exterior), cuts[1908594]], grid_size=1).difference(adjacent)
    return replace, wall.difference(axis.buffer(250, cap_style='flat')), axis.buffer(75, cap_style='flat')


def missing_entries(master, drawing_xy):
    """Vestibules 04-238 and 08-217 have door swings but no visitor thresholds."""
    keys = {431674, 431937, 432339, 432449, 931458, 2121149, 1513313, 1994899}
    cuts = sections_at(master, 694, 4400, keys, drawing_xy)
    project = projector(master['alignment'])
    # The outer leaf of 04-238 has only one indoor side. Show the opening
    # without treating that side as a new entrance into the route network.
    hosts = {1607650: 432339, 1607697: 431937, 1513787: 1513313}
    spans = {}
    for door in master['doors']:
        key = door['nativeElementId']
        if key not in hosts or door['levelId'] != 694:
            continue
        opening = project({'ringsFeet': [door['footprintFeet']]})
        shape = sh.transform(opening, lambda xy: drawing_xy(xy, master['alignment']))
        if (door['hostWallNativeElementId'] != hosts[key] or shape.distance(cuts[hosts[key]]) > 5
                or door['state'] != ('unmatched' if key == 1607650 else 'connected')):
            raise ValueError('Recheck the Floor 2 vestibule doors.')
        spans[key] = shape
    if spans.keys() != hosts.keys():
        raise ValueError('Missing a Floor 2 vestibule opening.')
    return list(cuts.values()), sh.union_all(list(spans.values()), grid_size=1)


def entrance_parts(level, master, faces, omit, detail, panels, rooms, doors, frames, drawing_xy):
    """Return common walls, removable inner dividers and door panels for each slab."""
    group = master['floors'][FLOORS.index(level)]
    base = round(group['elevationFeet'] * 304.8)
    if level == '2':
        # A continuous wall occupies the outer double door of 04-238 in
        # the visitor. Retire the complete prism, including its two ends.
        old = sh.Polygon([(-38827, -19155), (-38643, -19109), (-39238, -16683), (-39422, -16728)])
        offsets = replaced_faces(faces, 0, [old])
        if len(offsets) != 12 or set(offsets).intersection(omit):
            raise ValueError('Recheck the outer double door at 04-238.')
        omit.extend(offsets)
    visible = np.ptp(faces[:, :, 1], axis=1) == 0
    hidden = np.asarray(omit, dtype=int) // 3
    visible[hidden[hidden < len(faces)]] = False
    flat = faces[visible].copy()
    flat[:, :, 1] += base
    tops = np.vstack([flat, detail, panels])
    tops = tops[np.ptp(tops[:, :, 1], axis=1) == 0]
    tree = sh.STRtree(sh.polygons(tops[:, :, [0, 2]]))
    plates = threshold_faces(faces)
    enclosures = []
    for native in master['nativeLevels']:
        lid = native['id']
        height = round(native['elevationFeet'] * 304.8)
        if lid not in group['levelIds'] or height == 3000:
            continue
        columns, walls, openings = material_index(master, height, drawing_xy, group_column_parts=True)
        common = list(shafts(master, lid, height, drawing_xy))
        support = horizontal(flat, height + 5, [0xf7f7f5]).buffer(2)
        sh.prepare(support)
        paths = floor_paths(master, lid, drawing_xy)
        posts = list(corridor_posts(columns, walls, openings, support, paths))
        partitions, spans = [], []
        if level == '2':
            returns, openings2 = missing_entries(master, drawing_xy)
            common.extend(returns)
            spans.append(openings2)
        elif level == '1':
            for outside, inside, span in paired_entries(faces, plates, rooms, height - base + 25,
                                                       walls, doors, frames):
                common.append(outside)
                partitions.append(inside)
                spans.append(span)
        stair_parts = stair_walls(master, lid, height, paths, drawing_xy)
        if not common and not posts and not stair_parts:
            continue
        boundary = sh.union_all(common + partitions + posts, grid_size=1)
        existing = tops[tree.query(boundary, predicate='intersects')]
        high = existing[(existing[:, 0, 1] >= height + 595) & (existing[:, 0, 1] <= height + 630)]
        door_ids = openings.query(boundary, predicate='dwithin', distance=4)
        protected = existing[((existing[:, 0, 1] == height + 25) & (existing[:, 0, 3] == 0x9ecbf1))
                             | ((existing[:, 0, 1] >= height) & (existing[:, 0, 1] < height + 610)
                                & np.isin(existing[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0xbcd7d0, 0x90b6ae]))]

        def remaining(parts, solids):
            if not parts:
                return sh.Polygon()
            exclude = sh.union_all([*sh.polygons(solids[:, :, [0, 2]]), *sh.polygons(protected[:, :, [0, 2]]),
                                    *openings.geometries[door_ids], *spans], grid_size=1)
            cut = sh.difference(sh.union_all(parts, grid_size=1), exclude, grid_size=1)
            return sh.union_all([p for p in sh.get_parts(polygons(cut))
                                 if p.area > 1200 and not p.buffer(-5).is_empty], grid_size=1)

        # The post cap is 10 mm above the room tops. Let it cover the old
        # round corner without cutting the room's selection ring. Preserve
        # all existing jambs, stair treads and both flat and raised doors.
        jambs = high[(high[:, 0, 1] != height + 600) | np.isin(high[:, 0, 3], [WALL, 0x9ecbf1])]
        fixed = sh.union(remaining(common, high), remaining(posts, jambs), grid_size=1)
        divider = remaining(partitions, high)
        span = sh.union_all(spans, grid_size=1)
        yield height, fixed, divider, span
        if stair_parts:
            wall = stair_enclosure(stair_parts, height, tops, tree, openings, [fixed, divider, span])
            enclosures.append((height, wall, sh.Polygon(), sh.Polygon()))
    yield from enclosures
