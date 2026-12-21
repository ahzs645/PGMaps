"""Display-only additions for the web cutaway. Inputs are pinned by prepare-exterior.py."""
import gzip
import json
import struct
from functools import cache

import numpy as np
import shapely as sh

from corridor_finishes import corridor_finishes, threshold_faces
from circulation_surfaces import (
    LEVELS, SIDE, WALK, WALL, lounge, low_sections, office_corners, stair_finishes, theatre_entries, turning_landing,
)
from door_display import DoorDisplay
from lower_levels import add_lower_levels
from entrance_surfaces import bridge_door, entrance_parts
from room_recesses import material_index
from vestibules import DESTINATIONS, PASSAGES, entrances, joined_shape, polygon, shared_door, verify_connections
from facade_details import facade_details
from agora_gallery import TEACHING, agora_gallery, agora_stair, gallery_finishes, row_colour, theatre_floor
from agora_lounge import agora_lounge
from library_bays import library_bays
from mccaffray_atrium import mccaffray_atrium
from mccaffray_doors import mccaffray_doors
from mccaffray_rooms import mccaffray_rooms
from lecture_hall import lecture_hall
from mccaffray_stairs import mccaffray_stairs
from stair_guards import stair_guards
from research_bays import research_bays
from research_stairs import research_stairs
from mccaffray_entry import mccaffray_entry
from lecture_lobby import lecture_lobby
from door_alignment import deep_thresholds
from teaching_lab import teaching_lab
from teaching_stairs import teaching_stairs
from centre_stairs import centre_stairs
from centre_washrooms import washroom_bays
from campus_stairs import campus_stairs
from surface_depth import resolve_floor_overlaps
from facility_rooms import facility_outlines
from reviewed_joins import printing_join
from room_corners import room_corners
from room_partitions import room_partitions, room_post_finishes
from room_fronts import office_divider
from wall_joins import wall_joins
from wall_returns import wall_returns
from room_master import FLOORS, projector
from room_walls import PRINTING, floor_walls, horizontal


def outlines(faces, labels):
    """Reassemble room tops from the visitor's horizontal triangles, in millimetres."""
    areas, cells = {}, []
    room_colours = {0xbba9e6, 0xf1f2f4, 0xffce7c, 0xa1d9bf, 0xffdb95, 0xc9b9ed,
                    0xeab9d4, 0xf7cea0, 0xdcd7ed, 0xbce7f1, 0xbde5ef, 0xffd28c, 0xdfb6bd}
    flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
    for height in sorted({row[2] for row in labels}):
        level = flat[flat[:, 0, 1] == height]
        ids = [(name, x, z) for name, x, y, z in labels if y == height]
        points = sh.points([(x, z) for _, x, z in ids])
        for colour in np.unique(level[:, 0, 3]):
            # Never assign a wall, door or the whole underlying floor to a room.
            if colour not in room_colours and colour != 0xdcebf2:
                continue
            tops = level[level[:, 0, 3] == colour]
            triangles = sh.polygons(tops[:, :, [0, 2]])
            merged = sh.union_all(triangles, grid_size=1)
            # Rounding the tile to mm can split a single top along a
            # tessellation seam (notably the Bookstore). Close those cracks
            # only when they don't join two labelled rooms.
            joined = merged.buffer(2, join_style='mitre').buffer(-2, join_style='mitre')
            parts = sh.get_parts(merged)
            for region in sh.get_parts(joined):
                matches = np.flatnonzero(sh.dwithin(region, points, 2))
                if len(matches) > 1:
                    # If two rooms touch only after closing a crack, use
                    # the original boundaries. Keep genuine shared suites.
                    pieces = parts[sh.intersects(parts, region)]
                else:
                    pieces = [region]
                for part in pieces:
                    if part.area < 100000:
                        continue
                    owners = np.flatnonzero(sh.dwithin(part, points, 2))
                    if not len(owners):
                        # A visible room doesn't always have a public name.
                        # Emit only its tint, an interior point and its shape.
                        if colour in room_colours:
                            cells.append((height, int(colour), part))
                        continue
                    if len(owners) > 1 and colour == 0xdcebf2:
                        continue
                    for index in owners:
                        name = ids[index][0]
                        if name not in areas or areas[name][1].area < part.area:
                            areas[name] = (height, part)

    # The 07 lecture theatre labels sit a metre above their flat floor.
    # 06-250A is 41 mm beyond the edge. Only pair unique matches in both
    # directions, after resolving all labels on their own plane.
    unused = [(name, sh.Point(x, z)) for name, x, _, z in labels if name not in areas]
    matches = [[name for name, point in unused if sh.dwithin(poly, point, 50)]
               for _, _, poly in cells]
    unlisted = []
    for (height, colour, poly), owners in zip(cells, matches):
        if len(owners) == 1 and sum(owners[0] in group for group in matches) == 1:
            areas[owners[0]] = (height, poly)
        else:
            centre = poly.representative_point()
            unlisted.append([round(centre.x), height, round(centre.y), colour, rings(poly)])
    return {name: [height, rings(poly)] for name, (height, poly) in areas.items()}, unlisted


def rings(poly):
    # Drop tessellation noise, but preserve concavities and holes.
    return [np.rint(np.array(r.coords[:-1])).astype(int).ravel().tolist()
            for r in sh.get_rings(poly.simplify(12))]


def slab_top(faces, height):
    tops = faces[(faces[:, :, 1] == height).all(axis=1)]
    return sh.union_all(sh.polygons(tops[:, :, [0, 2]]), grid_size=1)


def theatre_aisles(shared, rooms):
    """The visitor puts these six sloping aisles in both theatre modes.
    Pair them with their own low room top before moving them to steps."""
    offsets = np.flatnonzero(shared[:, 0, 3] == 0xd3d6d4)
    slopes = shared[offsets]
    aisles = sh.get_parts(sh.union_all(sh.polygons(slopes[:, :, [0, 2]]), grid_size=1))
    matched = np.zeros(len(aisles), dtype=bool)
    for number in ('07-150', '07-152', '07-158'):
        height, shape = rooms[number]
        outer, *holes = [np.reshape(ring, (-1, 2)) for ring in shape]
        top = sh.Polygon(outer, holes)
        beside = sh.dwithin(aisles, top, 2)
        if height != 600 or beside.sum() != 2 or matched[beside].any():
            raise ValueError('Recheck the paired lecture theatre ramps.')
        matched |= beside
        complete = sh.union_all([top, *aisles[beside]], grid_size=1)
        if complete.geom_type != 'Polygon':
            raise ValueError('Disconnected lecture theatre aisle.')
        rooms[number] = [height, rings(complete)]
    if not matched.all():
        raise ValueError('Unexpected shared ramp outside the lecture theatres.')
    return (offsets * 3).tolist(), slopes


def theatre_tops(rooms, cells):
    """One selectable room per lecture theatre, including its high entrance.

    Match the entire shared edge after the ordinary room/column corrections.
    Keep the original cell ordering for the reviewed partition identities.
    """
    tops, landings = [], []
    for number in ('07-150', '07-152', '07-158'):
        lower = polygon(rooms[number][1])
        matches = [(i, polygon(shape)) for i, (_, y, _, colour, shape) in enumerate(cells)
                   if y == 1600 and colour == 0xffce7c and lower.distance(polygon(shape)) <= 1]
        if len(matches) != 1:
            raise ValueError(f'Recheck the upper entrance for {number}.')
        index, landing = matches[0]
        whole = sh.union(lower, landing, grid_size=1)
        shared = landing.boundary.intersection(lower.boundary.buffer(2))
        if (not 9500 < shared.length < 9900 or index in landings or whole.geom_type != 'Polygon'
                or whole.interiors or not 105e6 < whole.area < 112e6):
            raise ValueError(f'Recheck the seating edge at {number}.')
        centre = whole.centroid
        rooms[number] = [1600, rings(whole), [round(centre.x), round(centre.y)]]
        landings.append(index)
        tops.append(whole)
    return tops, landings


def selection_surfaces(rooms, cells, landings):
    """Keep the visitor mesh and stable CAD indices, but pick visible surfaces only.

    The visitor paints the room use 25 mm above each slab, then draws
    a block over it. At a tilt the exposed side can otherwise select
    the lower copy, or a single footprint below several different rooms.
    """
    hidden = set(landings)
    shapes = [polygon(row[4]) for row in cells]
    # A label can be attached to the paint instead of the block (04-S102).
    # Only transfer it to a single coincident top on the very same slab.
    for name, (y, loops, *anchor) in rooms.items():
        if y % 100 != 25:
            continue
        lower = polygon(loops)
        matches = [i for i, (_, h, *_) in enumerate(cells)
                   if h == y + 575 and lower.equals(shapes[i])]
        if len(matches) == 1:
            hidden.add(matches[0])
            rooms[name] = [y + 575, loops, *anchor]

    surfaces = [(row[0], polygon(row[1])) for row in rooms.values()]
    surfaces.extend((cell[1], shapes[i]) for i, cell in enumerate(cells) if i not in hidden)
    index = sh.STRtree([shape for _, shape in surfaces])
    for i, (_, y, _, _, _) in enumerate(cells):
        if y % 100 != 25:
            continue
        lower = shapes[i]
        above = [surfaces[j][1] for j in index.query(lower) if surfaces[j][0] > y]
        if not above:
            continue
        visible = sh.difference(lower, sh.union_all(above, grid_size=1), grid_size=1)
        if visible.area >= lower.area * .99:
            continue
        # Retain real exposed floor at the edges of the split-level 08
        # theatres. A narrow strip along a wall is not a separate room.
        parts = [p for p in sh.get_parts(visible) if not p.buffer(-200).is_empty]
        if not parts:
            hidden.add(i)
        elif len(parts) == 1:
            point = parts[0].representative_point()
            cells[i] = [round(point.x), y, round(point.y), cells[i][3], rings(parts[0])]
        else:
            raise ValueError(f'Recheck the disconnected floor around cell {i}.')
    return sorted(hidden)


def lobby_stair(drawings, omit):
    """Use the same two flights and landing on both sides of the 06 lobby.

    Floor 3 clips the incoming stair at 7.4 m. Here the local floor is at
    9.1 m. The visitor on Floor 2 has the complete stair up to that landing.
    """
    visitor = drawings['3'][0]
    plate = slab_top(visitor[visitor[:, 0, 3] == 0xf7f7f5], 1705)
    probe = sh.Point(9700, 105400)
    shell, = (p for p in sh.get_parts(plate) if sh.Polygon(p.exterior).contains(probe))
    opening, = (sh.Polygon(r) for r in shell.interiors if sh.Polygon(r).contains(probe))
    band = opening.buffer(4)
    sh.prepare(band)

    def flight(level, count):
        faces, _, shared, *_ = drawings[level]
        ids = np.flatnonzero(np.isin(faces[:shared//3, 0, 3], [0xc8ded2, 0xbdd5c9, 0xa8bbb1, 0x9fb3a9]))
        ids = ids[sh.contains_xy(band, faces[ids, :, 0], faces[ids, :, 2]).all(1)]
        if len(ids) != count:
            raise ValueError(f'Recheck the 06 lobby stair on {level}.')
        return ids

    entire = drawings['2'][0][flight('2', 528)].copy()
    entire[:, :, 1] += 4400
    clipped = flight('3', 228)
    if (set(3 * clipped).intersection(omit) or entire[:, :, 1].min() != 4400
            or entire[:, :, 1].max() != 8853 or visitor[clipped, :, 1].max() != 1453):
        raise ValueError('Recheck the 06 split level and stair extents.')
    omit.extend((3 * clipped).tolist())
    return entire, sh.Polygon(shell.exterior)


def drawing_xy(xz, alignment):
    """Revit millimetres to the visitor's local MapLibre metres, rounded to mm.
    The visitor goes through geographic coordinates. Omitting that step puts
    the bridge glass about 17 cm away from its mullions in Building 10.
    """
    lat = np.deg2rad(alignment['originGeographic'][1])
    ref = np.deg2rad(alignment['projectionLatitude'])
    x, z = xz.T / 6378137000
    north = np.arcsinh(np.tan(lat)) - np.arcsinh(np.tan(lat - z))
    # Preserve float64 for Shapely's transform callbacks. Mesh writers
    # convert the rounded coordinates to integer millimetres at the end.
    return np.rint(np.column_stack([x / np.cos(ref), north]) * (6371008800 * np.cos(lat)))


# Reviewed partitions only. A column in open space or at an entrance remains
# a separate obstruction. The last pair meets the south hall at a right angle.
EMBEDDED_COLUMNS = ((15573, -5108), (16974, -306), (18368, 4484), (19757, 9255))


def straighten_partitions(faces, cells, omit):
    """Redraw both room tops at each reviewed 07 column, including picking."""
    sides = {0xc9b9ed: 0xab9eca, 0xffdb95: 0xdabb7e}
    candidates = np.flatnonzero(np.isin(faces[:, 0, 3], [*sides, *sides.values()]))
    xy = faces[candidates][:, :, [0, 2]].mean(axis=1)
    result = []
    for centre in EMBEDDED_COLUMNS:
        replacements = []
        for cell in cells:
            x, y, z, tint, shape = cell
            if y != 1600 or tint not in sides or len(shape) != 1:
                continue
            points = np.reshape(shape[0], (-1, 2))
            near = np.linalg.norm(points - centre, axis=1) < 330
            if near.sum() < 3:
                continue
            # Roll the ring so the arc lies between the last and first
            # straight sections. Preserve every other corner and jamb.
            start, = np.flatnonzero(~near & np.roll(near, 1))
            ring = np.roll(points, -start, axis=0)
            a, b = ring[-near.sum()], ring[-1]
            straight = ring[:-near.sum()]
            u, v = a - straight[-1], b - straight[0]
            # At 07-766 the column occupies a corner rather than a half circle.
            if abs(u @ v) < 0.1 * np.linalg.norm(u) * np.linalg.norm(v):
                t, _ = np.linalg.solve(np.column_stack([u, -v]), b - a)
                straight = np.vstack([straight, np.rint(a + t * u)])
            old, top = sh.Polygon(points), sh.Polygon(straight)
            if (not top.is_valid or not top.covers(sh.Point(x, z))
                    or not 10000 < top.area - old.area < 160000
                    or not top.buffer(12).covers(old)
                    or not sh.Point(centre).buffer(350).covers(top.difference(old.buffer(12)))):
                raise ValueError('Recheck the wall and threshold at a Building 07 column.')
            # Visitor tops and opaque sides are independent of the floor
            # paint, doors and stairs. Retire just those two materials.
            band = old.buffer(16)
            ids = candidates[sh.contains_xy(band, *xy.T)]
            if (set(faces[ids, 0, 3]) != {tint, sides[tint]}
                    or not sh.contains_xy(band, faces[ids, :, 0], faces[ids, :, 2]).all()):
                raise ValueError('A room no longer has an independent display block.')
            omit.extend((3 * ids).tolist())
            cell[4] = rings(top)
            replacements.append(top)
            result.append((top, tint, sides[tint]))
        if len(replacements) != 2 or not 90 < replacements[0].distance(replacements[1]) < 210:
            raise ValueError('The Building 07 partition must still separate its two rooms.')
    return result


def first_floor(master, faces, rooms, cells, omit):
    # The unnamed area between 07-751 and 07-752 is already an independent
    # floor finish. Keep its exact jambs and both end partitions.
    flat = faces[(faces[:, :, 1] == 1025).all(axis=1)]
    blank = horizontal(flat, 1025, [0xf7f7f5])
    hall, = (p for p in sh.get_parts(blank) if p.contains(sh.Point(22200, 1000)))
    if not 14.39e6 < hall.area < 14.42e6:
        raise ValueError('Check the unlabelled hall north of 07-751.')

    # At 07-100 the visitor block extends into the 175 mm cavity between
    # walls 338156 and 752192. Close just its mouth at the return of 337947.
    height, (outline,) = rooms['07-100']
    vestibule = sh.Polygon(np.reshape(outline, (-1, 2)))
    end, corner = np.array([33411, -43291]), np.array([34735, -38742])
    across = np.array([33243, -43242]) - end
    strip = sh.Polygon([end, corner, corner + across, end + across])
    kept = sh.difference(vestibule, strip.buffer(1, join_style='mitre'), grid_size=1)
    if height != 1600 or kept.geom_type != 'Polygon' or not 5.67e6 < kept.area < 5.73e6:
        raise ValueError('Check both doors and the wall return at 07-100.')
    rooms['07-100'] = [height, rings(kept), [round(kept.centroid.x), round(kept.centroid.y)]]

    # The 10-1572 stair is on the +1 m split level. The exterior stops at
    # zero and the floor pass clears its depth. Restore the three outside
    # basement walls up to the slab, leaving the open well and entry intact.
    project = projector(master['alignment'])
    sides = []
    for level in master['nativeMaterialSections']['levels']:
        if level['levelId'] != 2295121 or abs(level['cutElevationFeet'] * 304.8 + 2170) > 1:
            continue
        for section in level['sections']:
            if section['nativeElementId'] in (2296538, 2296539, 2296564):
                for part in section['partsFeet']:
                    sides.append(sh.transform(project({'ringsFeet': part}),
                                              lambda xy: drawing_xy(xy, master['alignment'])))
    surround = sh.union_all(sides, grid_size=1)
    if len(sides) != 3 or surround.geom_type != 'Polygon' or surround.interiors:
        raise ValueError('Check the three basement walls around the Building 10 stair.')
    return hall, strip, surround, straighten_partitions(faces, cells, omit)


def bridge_glass(panels, height, alignment, faces, omit):
    """Replace the visitor's short opaque wall segments along both 10 links.
    Use only wall triangles entirely within the native glass and frame band.
    """
    heads = []
    for panel in panels:
        low, high = panel[:, :, 1].min(), panel[:, :, 1].max()
        if height <= low < height + 100 and high >= height + 610:
            xy = drawing_xy(panel.reshape(-1, 3)[:, [0, 2]], alignment)
            heads.append(sh.multipoints(xy).convex_hull)
    if not heads:
        return None
    # Span the gaps at the mullions, then allow for the projecting frame.
    glass = sh.union_all(sh.buffer(heads, 75, join_style='mitre'), grid_size=1).simplify(2)
    if height == 1000:
        # Ground-floor bays include opaque returns and doors, not links.
        return glass
    if len(sh.get_parts(glass)) != 2:
        raise ValueError('Check both Building 10 bridge outlines.')
    frame = glass.buffer(225, join_style='mitre')
    sh.prepare(frame)
    walls = np.flatnonzero(np.isin(faces[:, 0, 3], [0xdeded9, 0xa3a3a0]))
    inside = sh.contains_xy(frame, faces[walls, :, 0], faces[walls, :, 2]).all(axis=1)
    omit.extend((3 * walls[inside]).tolist())
    return glass


def mesh_writer(points, indices):
    def add(triangle, colour):
        for x, y, z in triangle:
            key = (int(x), int(y), int(z), colour)
            indices.append(points.setdefault(key, len(points)))

    def cap(footprint, y, colour):
        for face in sh.get_parts(sh.constrained_delaunay_triangles(footprint)):
            add([(round(x), y, round(z)) for x, z in face.exterior.coords[:-1]], colour)

    def side(a, b, base, top, colour):
        (x, z), (u, v) = a, b
        add([(x, base, z), (u, base, v), (x, top, z)], colour)
        add([(x, top, z), (u, base, v), (u, top, v)], colour)

    def edge(footprint, base, top, colour):
        for ring in sh.get_rings(sh.get_parts(footprint)):
            for a, b in zip(ring.coords, ring.coords[1:]):
                side(a, b, base, top, colour)

    return add, cap, side, edge


def cutaway(model, height, glass, additions, slopes, theatres, alignment, first, roofs, blocks, finishes, variants, lobby):
    """Native cut walls, stair treads, guards and optional theatre details."""
    points, indices = {}, []
    add, cap, side, edge = mesh_writer(points, indices)

    # The floor layer starts with fresh depth. A solid slab in the exterior
    # cannot occlude a lower run once it has been added to this drawing.
    slab = slab_top(model['slabs'], height)
    sh.prepare(slab)
    opening = None
    seating = None
    depth = 0
    if lobby is not None:
        # The exterior pass has its own depth buffer. Restore the actual
        # split-level perimeter here so an outside view cannot see the stair
        # through the facade. The slab already has the stairwell cut out.
        runs, perimeter = lobby
        edge(perimeter, 4390, 9090, 0)
        depth = len(indices)
        for tri in runs:
            add(tri[:, :3], int(tri[0, 3]))
    if height == 4400:
        # Restore the deck's depth without repainting the walking path.
        # Stay 5 mm below the lowest floor tint. The outer edge also hides
        # lower details in steep views across a narrow strip of deck.
        cap(slab, height - 10, 0)
        for p in sh.get_parts(slab):
            edge(sh.Polygon(p.exterior), -1000, height - 10, 0)
        depth = len(indices)

        # One continuous opening over 07-212, the central stair and 07-238.
        # Let the Revit deck determine the cut, including its stair returns.
        gallery = slab_top(model['gallery'], 3000)
        opening, = (sh.Polygon(r) for p in sh.get_parts(slab) for r in p.interiors
                    if gallery.intersects(sh.Polygon(r)))
        lower = slab_top(model['theatreFloor'], 0)
        landing = sh.intersection(gallery, opening, grid_size=1)
        seating = theatre_floor(sh.intersection(lower, opening, grid_size=1), landing, cap)
        seating = gallery_finishes(opening, landing, seating, cap, side)

    for face in roofs:
        add(face[:, :3], int(face[0, 3]))

    if first is not None:
        hall, strip, surround, partitions = first
        cap(hall, 25, 0xdfb6bd)
        for top, tint, side_colour in partitions:
            cap(top, 600, tint)
            edge(top, 0, 600, side_colour)
        cap(strip, 610, 0xdeded9)
        edge(strip, 600, 610, 0xa3a3a0)
        edge(surround, -2200, 1000, 0x7895a5)
        cap(surround, 1000, 0xdeded9)
        # 05-126: the two ascending visitor runs omit their intermediate
        # platform. Include the actual landing solid, with its angled ends.
        landing = model['flight-1305763'].copy()
        if set(landing[:, :, 1].flat) != {2729, 2779}:
            raise ValueError('Recheck the 05-126 landing between runs 1305306 and 1305425.')
        landing[:, :, [0, 2]] = drawing_xy(landing[:, :, [0, 2]].reshape(-1, 2), alignment).reshape(-1, 3, 2)
        for tri in landing:
            add(tri, 0xc8ded2 if np.all(tri[:, 1] == 2779) else 0xa8bbb1)
        # The visitor draws solid steps. Close the last riser between its
        # eleventh tread and the underside of the 50 mm landing.
        a, b = (54612, -41712), (56103, -41291)
        front = sh.LineString([a, b])
        if not slab_top(landing, 2779).boundary.buffer(1).covers(front):
            raise ValueError('Recheck the top riser at 05-126.')
        side(a, b, 2547, 2729, 0xa8bbb1)

    for shape, top, bottom, colour, shade in blocks:
        cap(shape, top, colour)
        edge(shape, bottom, top, shade)
    for shape, y, colour in finishes:
        cap(shape, y, colour)

    for y, walls, office, stair_edge in additions:
        if glass is not None and height >= 4400:
            # Do not reinsert a short wall section inside the curtain wall.
            walls = sh.difference(walls, glass.buffer(225, join_style='mitre'), grid_size=1)
        cap(walls, y + 610, 0xdeded9)
        edge(walls, y, y + 610, 0xa3a3a0)
        if stair_edge is not None:
            # Revit run 1460781 has 35 rises to the 4.4 m deck. Match
            # the two exposed tread ends to the visitor's step colours.
            for rise, colour in enumerate((0xbdd5c9, 0xc8ded2), start=1):
                top = y + round(4400 * rise / 35)
                tread = sh.intersection(slab_top(model['circular'], top), stair_edge, grid_size=1)
                cap(tread, top, colour)
                edge(tread, y, top, 0xa8bbb1)
        if office is not None:
            cap(office, y + 600, 0xc9b9ed)
            edge(office, y, y + 600, 0xab9eca)

    bottom = {-2200: -2200, 1000: -2200, 4400: -1000, 7400: 4400, 10400: 7400}[height]
    for key, triangles in model.items():
        if not key.startswith(('rail-', 'flight-')):
            continue
        if lobby is not None and key in ('flight-1779327', 'flight-1779330', 'flight-1779332'):
            continue  # Already present in the complete visitor stair.
        low, high = triangles[:, :, 1].min(), triangles[:, :, 1].max()
        if key.startswith('rail-'):
            # The horizontal guards are 1.1 m high. Keep sloping railings
            # reaching the landing but omit the next storey's flight.
            gallery_rail = (opening is not None and high == 4100
                            and opening.contains(sh.Point(triangles[:, :, [0, 2]].mean(axis=(0, 1)))))
            if not gallery_rail and (not height < high <= height + 1150 or low < bottom):
                continue
            for tri in triangles:
                add(tri, 0x305465 if np.ptp(tri[:, 1]) < 280 else 0x517485)
        elif bottom <= low < height and high <= height:
            # Floor 1 is split over the slope. A stair above the local
            # datum is already shown by the visitor on that same floor.
            if height == 1000 and low >= -1000:
                continue
            # Omit only wholly covered flights. A stair starting beneath a
            # slab can still emerge through a genuine opening.
            if slab.covers(sh.multipoints(triangles.reshape(-1, 3)[:, [0, 2]]).convex_hull):
                continue
            # Tread tops and the underside of each nosing are 50 mm
            # apart. Vary the top by rise so the descent reads in plan.
            levels = np.unique(triangles[np.ptp(triangles[:, :, 1], axis=1) == 0, 0, 1])
            for tri in triangles:
                colour = 0x628d87
                if np.ptp(tri[:, 1]) == 0:
                    rise = np.searchsorted(levels, tri[0, 1]) // 2
                    colour = 0x90b6ae if rise % 2 else 0xbcd7d0
                add(tri, colour)

    if glass is not None:
        # The ground-floor bays share long stretches with the opaque wall
        # caps. The bridge ends also cross short returns on upper floors.
        # Keep one continuous frame just above the 610 mm cut, even at a tilt.
        edge(glass, height, height + 622, 0x8bbac7)
        cap(glass, height + 622, 0x557e8c)
    # In flat mode the seating and both aisles rise to the entrance.
    # The original low blocks and sloping aisles remain in stepped mode.
    common = len(indices)
    # A vertical skirt alone leaves a three-metre pit when viewed from
    # the side. Meet the rear aisles at their actual elevation instead.
    if seating is not None:
        cap(seating, 3000, TEACHING)
    for theatre in theatres:
        cap(theatre, 600, 0xffce7c)
        edge(theatre, -1000, 600, 0xdab069)
    plain = len(indices)
    for tri in slopes:
        add([(x, y - 1000, z) for x, y, z, _ in tri], 0xd3d6d4)
    if opening is not None:
        for tri in model['theatre-rows']:
            add(tri, row_colour(tri))
    # Reuse the indexed vertex table but keep optional vestibule triangles
    # outside both theatre ranges. No extra draw call or new floor fetch.
    for shape, low, tint, shade, target in variants:
        start = len(indices)
        cap(shape, low + 600, tint)
        edge(shape, low, low + 600, shade)
        target.setdefault('indices', []).extend(indices[start:])
        del indices[start:]
    return list(points), indices, common, plain, depth


def overhead_returns(model, height, faces):
    """Where a return flight sits directly above the descent, cut the
    upper flight after the landing. Keep the ascent and all stair wells
    with no flight below. Face offsets belong to this exact visitor tile."""
    if height not in (4400, 7400, 10400):
        return []
    incoming = [tri for key, tri in model.items() if key.startswith('flight-')
                and height - 100 < tri[:, :, 1].max() <= height]
    if not incoming:
        return []
    # 15 cm covers the stringers. Only the upper return, more than
    # 1.65 m over the current storey, can mask an arriving flight.
    footprint = sh.union_all(sh.polygons(np.concatenate(incoming)[:, :, [0, 2]]), grid_size=1).buffer(150)
    stairs = np.isin(faces[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9])
    upper = np.flatnonzero(stairs & (faces[:, :, 1].mean(axis=1) > 1650))
    xy = faces[upper][:, :, [0, 2]].mean(axis=1)
    return (3 * upper[sh.contains_xy(footprint, *xy.T)]).tolist()


def dining_spiral(level, faces, omit, vertices, order, common, plain):
    """Keep run 1717004 continuous above the dining hall at 07-301."""
    if level not in ('2', '3', '4'):
        return vertices, order, common, plain
    # This spiral crosses the arriving flight halfway round. The usual
    # overhead cut removes the middle of the run but leaves both ends.
    stairs = np.flatnonzero(np.isin(faces[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9]))
    x, z = faces[stairs][:, :, [0, 2]].mean(axis=1).T
    run = stairs[np.hypot(x - 51775, z - 81725) <= 2625]
    if level == '2':
        keep = set(3 * run)
        omit[:] = [i for i in omit if i not in keep]

    # Draw a riser between the top of one tread and the underside of
    # the next 50 mm tread. Use only the two shared radial endpoints.
    # Upper cuts include just the last part of the flight.
    flat = faces[run][np.ptp(faces[run, :, 1], axis=1) == 0]
    base = LEVELS[level][1]
    def edge_points(y):
        at = flat[flat[:, 0, 1] == y - base]
        return set(map(tuple, at[:, :, [0, 2]].reshape(-1, 2)))

    points = {tuple(point): i for i, point in enumerate(vertices)}
    extra = []
    _, _, side, _ = mesh_writer(points, extra)
    for i in range(2, 24):
        top = 4400 + 325 * i
        low = top - 325
        if low <= base:
            continue
        ends = sorted(edge_points(low) & edge_points(top - 50))
        if len(ends) != 2 or not 1480 < np.linalg.norm(np.subtract(*ends)) < 1520:
            raise ValueError('Recheck the shared tread edges above 07-301.')
        side(*ends, low, top - 50, 0xa8bbb1 if i % 2 == 0 else 0x9fb3a9)
    order[common:common] = extra
    return list(points), order, common + len(extra), plain + len(extra)


def circulation(level, master, faces, omit, vertices, order, common, plain, rooms, cells, doors, frames):
    """Add shared surfaces without renumbering the door and vestibule variants."""
    points = {tuple(point): i for i, point in enumerate(vertices)}
    extra = []
    _, cap, side, edge = mesh_writer(points, extra)
    base = -2200 if level == 'B' else -1000 if level == '1' else LEVELS[level][1]
    if level in LEVELS:
        height = LEVELS[level][1]
        walls, sections = low_sections(master, level, drawing_xy)
        if level == '1':
            walls = walls.union(lounge(faces, sections, omit))
            for cell, office in office_corners(faces, sections, cells, omit):
                cell[4] = rings(office)
                cap(office, 600, 0xc9b9ed)
                edge(office, 0, 600, 0xab9eca)
            perimeter, divider, panels = theatre_entries(master, faces, rooms, doors, frames, drawing_xy)
            cap(perimeter, -390, WALL)
            edge(perimeter, -1000, -390, SIDE)
            # The inner door and its returns disappear when the vestibule
            # is joined to the auditorium. Keep its outer entrance visible.
            frames['joinedEnd'] = len(frames['indices'])
            _, top, _, rim = mesh_writer(points, frames['indices'])
            for shape, tint, shade in ((divider, WALL, SIDE), (panels, 0x9ecbf1, 0x84abcb)):
                top(shape, -390, tint)
                rim(shape, -1000, -390, shade)
        cap(walls, height + 610, WALL)
        edge(walls, height, height + 610, SIDE)
    if level in ('1', '2'):
        landing = turning_landing(master, level, drawing_xy)
        cap(landing, 3000, 0xc8ded2 if level == '1' else 0xbcd7d0)
        edge(landing, 2950, 3000, 0xa8bbb1 if level == '1' else 0x628d87)
        if level == '1':
            # Close the remaining rise above the last solid visitor tread.
            a, b = (38246, -65956), (39301, -66263)
            if not landing.boundary.buffer(2).covers(sh.LineString([a, b])):
                raise ValueError('Recheck the last riser below 09-S301.')
            side(a, b, 2733, 2950, 0xa8bbb1)
            # The lower landing is in the visitor. Its first riser is open.
            side((36451, -67473), (37507, -67780), 600, 817, 0x9fb3a9)

    visible = np.ptp(faces[:, :, 1], axis=1) == 0
    hidden = np.asarray(omit, dtype=int) // 3
    visible[hidden[hidden < len(faces)]] = False
    detail = np.asarray(list(points), dtype=int).reshape(-1, 4)[order[:common] + extra].reshape(-1, 3, 4)
    for area, y, colour in stair_finishes(faces[visible], detail[np.ptp(detail[:, :, 1], axis=1) == 0], base):
        cap(area, y, colour)
    order[common:common] = extra
    return list(points), order, common + len(extra), plain + len(extra)


def complete_entrances(level, master, faces, omit, vertices, order, common, plain, rooms, doors, frames):
    """Keep entrances independent of the optional door and stepped seating modes."""
    points = {tuple(point): i for i, point in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    _, top, _, rim = mesh_writer(points, frames['indices'])
    vertices = np.asarray(vertices, dtype=int).reshape(-1, 4)
    detail = vertices[order[:common]].reshape(-1, 3, 4)
    panels = vertices[frames['indices']].reshape(-1, 3, 4)
    if level == '3':
        replace, wall, span = bridge_door(master, detail, faces, frames, drawing_xy)
        order[:common] = np.reshape(order[:common], (-1, 3))[~replace].ravel().tolist()
        common -= int(replace.sum()) * 3
        plain -= int(replace.sum()) * 3
        detail = detail[~replace]
        cap(wall, 8010, WALL)
        edge(wall, 7400, 8010, SIDE)
        top(span, 8010, 0x9ecbf1)
        rim(span, 7400, 8010, 0x84abcb)

    for h, walls, divider, spans in entrance_parts(level, master, faces, omit, detail, panels,
                                                  rooms, doors, frames, drawing_xy):
        cap(walls, h + 610, WALL)
        edge(walls, h, h + 610, SIDE)
        if level == '2':
            # The visitor has no sill here. Field and the web flat-door
            # mode both use the shared base of the passage panel.
            cap(spans, h + 25, 0x9ecbf1)
            edge(spans, h, h + 25, 0x84abcb)
            top(spans, h + 610, 0x9ecbf1)
            rim(spans, h + 25, h + 610, 0x84abcb)
            continue
        # Append after joinedEnd so the inner wall and door are hidden together.
        for shape, tint, shade in ((divider, WALL, SIDE), (spans, 0x9ecbf1, 0x84abcb)):
            top(shape, h + 610, tint)
            rim(shape, h, h + 610, shade)
    order[common:common] = extra
    return list(points), order, common + len(extra), plain + len(extra)


def finish_cutaway(level, master, faces, lower_faces, omit, points, order, common, solid_end,
                   rooms, cells, doors, frames, depth, shared, room_sills):
    """Keep the public tile immutable. Each stage shares its triangle omissions and pick rings."""
    for build in (facade_details, agora_lounge, library_bays, mccaffray_rooms, mccaffray_atrium,
                  mccaffray_stairs, stair_guards, research_bays, research_stairs,
                  mccaffray_entry, lecture_lobby):
        points, order, common, solid_end = build(
            level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer)
    points, order, common, solid_end = lecture_hall(
        level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer,
        lower_faces, frames)
    points, order, common, solid_end = agora_gallery(
        level, master, faces, points, order, common, solid_end, drawing_xy, mesh_writer, frames)
    points, order, common, solid_end = agora_stair(
        level, master, faces, omit, points, order, common, solid_end, mesh_writer)
    points, order, common, solid_end = mccaffray_doors(
        level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer,
        frames, room_sills)
    points, order, common, solid_end = teaching_lab(
        level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer,
        frames, room_sills)
    points, order, common, solid_end = teaching_stairs(
        level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer)
    points, order, common, solid_end = centre_stairs(
        level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer)
    points, order, common, solid_end = campus_stairs(
        level, master, faces, omit, points, order, common, solid_end, rooms, cells, drawing_xy, mesh_writer)
    if level != 'B':
        table = {tuple(row): i for i, row in enumerate(points)}
        additions = []
        _, cap, _, edge = mesh_writer(table, additions)
        base = round(master['floors'][FLOORS.index(level)]['elevationFeet'] * 304.8)
        for number, outline, bay in washroom_bays(master, level, rooms, drawing_xy):
            height = base + rooms[number][0]
            cap(bay, height, 0xbce7f1)
            edge(bay, height - 575, height, 0xa0c5ce)
            rooms[number][1] = rings(outline)
        points = list(table)
        order[common:common] = additions
        common += len(additions)
        solid_end += len(additions)
    points, order, common, solid_end = wall_returns(
        level, master, faces[:shared // 3], omit, points, order, common, solid_end,
        frames, room_sills, drawing_xy, mesh_writer)
    return resolve_floor_overlaps(level, faces[:shared // 3], omit, points, order, common, solid_end, depth or 0,
                                  optional=doors + frames['offsets'], frames=frames)


def write_details(page, output, drawings, model, panels, master, patches, roofs):
    report = []
    for level, height, group in zip(FLOORS, (-2200, 1000, 4400, 7400, 10400), master['floors'], strict=True):
        faces, labels, shared, plain, tile = drawings[level]
        rooms, cells = outlines(faces[:plain // 3], labels)
        reviewed = []
        omit = overhead_returns(model, height, faces)
        additions = list(floor_walls(master, group, faces, plain, reviewed, omit, patches))
        report.extend((level, *row) for row in reviewed)
        office_count = sum(office is not None for _, _, office, _ in additions)
        if office_count != int(level == '1'):
            raise ValueError('Recheck the Printing Office location.')
        for index, (y, walls, office, stair_edge) in enumerate(additions):
            if office is not None:
                if y != 0:
                    raise ValueError('Recheck the Printing Office floor.')
                office, selection = printing_join(office, rings(office))
                additions[index] = (y, walls, office, stair_edge)
                for number in sorted(PRINTING):
                    rooms[number] = [y - round(group['elevationFeet'] * 304.8) + 600, selection.copy()]
        slopes, theatres, landings = [], [], []
        if level == '1':
            offsets, slopes = theatre_aisles(faces[:shared // 3], rooms)
            omit.extend(offsets)
        first = first_floor(master, faces[:plain // 3], rooms, cells, omit) if level == '1' else None
        common_faces = faces[:shared // 3]
        blocks, finishes = wall_joins(common_faces, rooms, cells, omit, height, additions)
        corners, paint = room_corners(common_faces, rooms, cells, omit, height)
        blocks.extend(corners)
        finishes.extend(paint)
        walls = [(y, shape) for y, shape, _, _ in additions]
        entries = entrances(master, rooms)
        verify_connections(master, entries)
        # Use the native low section per slab, including the split floors.
        @cache
        def posts(elevation):
            return material_index(master, elevation, drawing_xy, columns_only=True)

        blocks.extend(room_partitions(common_faces, rooms, cells, omit, level, height, walls, master, drawing_xy))
        base = -1000 if first else height
        finishes.extend(room_post_finishes(common_faces, rooms, cells, omit, blocks, walls, base, posts))
        display = DoorDisplay(master, drawing_xy)
        strips, doors = corridor_finishes(common_faces, rooms, cells, omit, height, walls,
                                         first[0] if first else None, entries.values(), posts, display)
        frames = dict(offsets=display.offsets, indices=[])
        variants = [(*variant, frames) for variant in display.variants]
        choices = {}
        plates = threshold_faces(common_faces)
        for name, (y, shape) in entries.items():
            low = base + y - 25
            choices[name] = {}
            variants.append((shape, low, 0xf1f2f4, 0xcecfd0, choices[name]))
            if name in PASSAGES:
                parent = PASSAGES[name]
                shared_door(common_faces, plates, rooms, name, parent, y, shape, 0)
                choices[name]['passage'] = parent
            if name in DESTINATIONS:
                joined = joined_shape(common_faces, plates, rooms, name, y, shape)
                parent = DESTINATIONS[name]
                link = dict(parent=parent, rings=rings(joined))
                choices[name]['joined'] = link
                colours = (0xbba9e6, 0x9f90c4) if parent == '09-292' else (0xffce7c, 0xdab069)
                variants.append((joined, low, *colours, link))
        finishes.extend(strips)
        if first:
            finishes.append(office_divider(rooms))
            theatres, landings = theatre_tops(rooms, cells)
            # Reported lift at the closed end of 07-224, between the WCs.
            # Outline the actual bay behind the two jambs. No route edge.
            bay = sh.Polygon([(-16675, 76747), (-16051, 78891), (-14132, 78332), (-14756, 76188)])
            support = slab_top(common_faces[common_faces[:, 0, 3] == 0xdcebf2], 1025)
            if not support.buffer(2).covers(bay):
                raise ValueError('Recheck the end of 07-224.')
            finishes.append((bay, 38, 0xf1f2f4))
        lobby = lobby_stair(drawings, omit) if level == '3' else None
        glass = bridge_glass(panels, height, master['alignment'], faces, omit)
        points, order, common, solid_end, depth = cutaway(
            model, height, glass, additions, slopes, theatres, master['alignment'], first, roofs.get(level, ()),
            blocks, finishes, variants, lobby)
        points, order, common, solid_end = circulation(
            level, master, common_faces, omit, points, order, common, solid_end, rooms, cells, doors, frames)
        points, order, common, solid_end = complete_entrances(
            level, master, common_faces, omit, points, order, common, solid_end, rooms, doors, frames)
        points, order, common, solid_end = dining_spiral(
            level, common_faces, omit, points, order, common, solid_end)
        # Length-prefixed indexed drawing, then the matching tile hash and
        # picking rings. The basement has no stair descending below it.
        extra = dict(tile=tile, rooms=rooms, cells=cells, overhead=omit, roomDoors=doors, passageDoors=frames)
        if deep := deep_thresholds(level, master, faces[:shared // 3], drawing_xy):
            extra['deepThresholds'] = deep
        if level == 'B':
            points, order, common, solid_end, extra['roomSills'] = add_lower_levels(
                points, order, common, solid_end, rooms, frames, mesh_writer, rings)
        points, order, common, solid_end = finish_cutaway(
            level, master, faces, drawings['2'][0], omit, points, order, common, solid_end,
            rooms, cells, doors, frames, depth, shared, extra.setdefault('roomSills', []))
        extra['coveredCells'] = selection_surfaces(rooms, cells, landings)
        if choices:
            extra['vestibules'] = choices
        if depth:
            extra['depth'] = depth
        size = len(order)
        mesh = b''
        if size:
            header = struct.pack('<5I', 1, len(points), size, common, solid_end)
            mesh = (header + np.array(points, dtype='<i4').T.tobytes()
                    + np.diff(order, prepend=0).astype('<i4').tobytes() + b'[]')
        packet = struct.pack('<I', len(mesh)) + mesh + json.dumps(extra, separators=(',', ':')).encode()
        print(level, len(rooms), 'room outlines,', len(cells), 'unlabelled,', len(order) // 3, 'cutaway faces')
        (output / f'floor-details-{level}.bin').write_bytes(gzip.compress(packet, mtime=0))
    (output / 'facility-cells.json').write_text(json.dumps(facility_outlines(page), separators=(',', ':')) + '\n')
    return report
