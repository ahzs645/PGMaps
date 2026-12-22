"""Upper Agora entrances on the 3 m gallery and adjoining 4.4 m entry."""
import numpy as np
import shapely as sh

from circulation_surfaces import WALL, SIDE, WALK, sections_at
from facade_details import openings
from room_walls import horizontal, polygons


# 07 Agora LVL 0 and 2. Each upper theatre approach has two vestibules
# flanking a projection room. The extra inner door leads to the booth.
# The Revit door footprints are unmatched at this split level. They
# identify physical openings but do not establish visitor graph edges.
GALLERY = {
    1767155: 1288030, 1767184: 1288484,  # 07-277
    1767343: 1767293,                   # 07-278
    1767382: 1288030, 1767464: 1288484,  # 07-279
    1283601: 1283558, 1283658: 1283366,  # 07-274
    1283830: 1283779,                   # 07-273
    1766828: 1283558, 1284131: 1283366,  # 07-272
    1286051: 1286050, 1287688: 1287687,  # 07-S202 and 07-S203
}
ENTRY = {
    1281034: 1281028, 1281036: 1281028, 1281528: 1281522, 1281530: 1281522,
    1286972: 1286971, 1287219: 1287218,  # upper landing of 07-S203
    1284915: 1284914,                    # upper landing of 07-S202
}
TEACHING = 0xffce7c


def theatre_floor(lower, gallery, cap):
    """Separate the two auditoriums from the shared slab under the stair."""
    visible = sh.difference(lower, gallery, grid_size=1)
    # The west end of 07-212 shares an open edge with the stair return.
    # Continue the end of the seating bank to the gallery corner.
    end = sh.LineString([(-19895, 53195), (-18214, 58904)])
    parts = sh.get_parts(sh.difference(visible, end.buffer(4000, single_sided=True), grid_size=1))
    rooms = []
    for x, z in [(-12680, 53400), (-2800, 87350)]:
        room, = parts[sh.contains_xy(parts, x, z)]
        if not 156e6 < room.area < 159e6:
            raise ValueError('Recheck the Agora seating boundaries below the gallery.')
        rooms.append(room)
    seating = sh.union_all(rooms, grid_size=1)
    cap(sh.difference(lower, seating, grid_size=1), 0, 0xaac3ce)
    cap(seating, 0, TEACHING)
    return seating


def gallery_finishes(opening, landing, seating, cap, side):
    """The 3 m slab continues into both theatres behind the last row."""
    # Inside faces of 1288030 and 1283558, with the return at 07-279
    # and the side walls separating the end aisles from the two stairs.
    north = sh.Polygon([(-17513, 61358), (-5392, 57830), (-5650, 56943),
                        (-4583, 56633), (-5440, 53690), (-18771, 57036)])
    south = sh.Polygon([(-11113, 83165), (2022, 79342), (3140, 83184), (-9995, 87007)])
    aisles = sh.intersection(landing, sh.union(north, south), grid_size=1)
    if len(sh.get_parts(aisles)) != 2 or not 35e6 < aisles.area < 65e6:
        raise ValueError('Recheck both rear aisles on the Agora gallery.')
    cap(sh.difference(landing, aisles, grid_size=1), 3000, WALK)
    cap(aisles, 3000, TEACHING)
    # Only the exposed perimeter has a vertical face. A seam between
    # finishes on the same slab must not add another pair of faces.
    for rim in sh.get_rings(sh.get_parts(landing)):
        for a, b in zip(rim.coords, rim.coords[1:]):
            midpoint = sh.Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            rear = seating.distance(midpoint) < 2
            side(a, b, 2800, 3000, 0xdab069 if rear else 0x7895a5)

    # The long deck edges continue past the ends of the theatres. Split
    # them at the measured corners before assigning the inside finish.
    # Snap within the millimetre rounding of the two independent slabs.
    theatres = sh.union(seating, aisles, grid_size=1)
    cut = sh.snap(opening.exterior, theatres, 2)
    for a, b in zip(cut.coords, cut.coords[1:]):
        midpoint = sh.Point(np.mean([a, b], axis=0))
        side(a, b, 0, 4400, 0xdab069 if theatres.distance(midpoint) < 2 else 0x819ba9)

    # Close the ends below the gallery partitions, especially the 5.95 m
    # return at 07-212. Leave the adjacent stair floor and gallery intact.
    for rim in sh.get_rings(sh.get_parts(sh.snap(seating, landing, 2))):
        for a, b in zip(rim.coords, rim.coords[1:]):
            midpoint = sh.Point(np.mean([a, b], axis=0))
            if cut.distance(midpoint) >= 2:
                # Where the slab already has a lip, stop at its underside.
                top = 2800 if landing.boundary.distance(midpoint) < 2 else 3000
                side(a, b, 0, top, 0xdab069)
    # Split the two curved edges at the same rounded aisle vertices so
    # their coplanar flat tops have neither a sliver nor a second paint.
    return sh.snap(seating, aisles, 2)


def agora_stair(level, master, faces, omit, vertices, order, common, plain, mesh_writer):
    """One bank of seating and walking steps from the hall to the gallery."""
    if level not in ('1', '2'):
        return vertices, order, common, plain
    # Local axes of the 5.1 m gallery opening in the registered model.
    # The visitor treads on the lower sheet are offset by about 75 mm.
    origin = np.array([-7947, 68380])
    axes = np.array([[-0.96015635, 0.27946339], [0.27946339, 0.96015635]])
    indices = np.reshape(order[:common], (-1, 3))
    source = faces if level == '1' else np.asarray(vertices)[indices]
    colours = [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9] if level == '1' else [0x90b6ae, 0xbcd7d0, 0x628d87]
    candidates = np.flatnonzero(np.isin(source[:, 0, 3], colours))
    u, v = ((source[candidates][:, :, [0, 2]].mean(axis=1) - origin) @ axes.T).T
    remove = candidates[(u > -300) & (u < 5350) & (v > -1740) & (v < 5860)]
    if len(remove) != (480 if level == '1' else 996):
        raise ValueError('Recheck the Agora walking and seating flights.')
    if level == '1':
        omit.extend((remove * 3).tolist())
    else:
        indices = np.delete(indices, remove, axis=0)

    # Both 1C and the gallery drawing show three walking treads per
    # seating tier, with two at the top. Use the model's longer 300 mm
    # going and measured rises. Share vertices along the two inner edges.
    runs = {}
    for flight in master['stairDisplay']['sourceFlights']:
        if flight['stairElementId'] in (1279833, 1280525):
            for step in flight['treads']:
                runs.setdefault(step['runElementId'], []).append(round(step['elevationFeet'] * 304.8))
    left, seats, right = (sorted(runs[key]) for key in (1279966, 1280585, 1280331))
    if left != right or len(left) != 17 or len(seats) != 6 or left[-1] != 2833 or seats[-1] != 2571:
        raise ValueError('Recheck 07-S201 and the centre seating heights.')
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, side, _ = mesh_writer(points, extra)
    shade = 0x628d87
    tops = (0x90b6ae, 0xbcd7d0)

    def across(i):
        return [tuple(np.rint(origin + [300 * i, v] @ axes).astype(int)) for v in (-1541, -66, 4166, 5641)]

    previous = [0, 0, 0]
    a = across(0)
    for i, walk in enumerate(left):
        b = across(i + 1)
        heights = [walk, seats[i // 3], walk]
        for k, height in enumerate(heights):
            cap(sh.Polygon([a[k], a[k + 1], b[k + 1], b[k]]), height, tops[(i // 3 if k == 1 else i) % 2])
            if height > previous[k]:
                side(a[k], a[k + 1], previous[k], height, shade)
        # Only the exposed interval separates the two different rises.
        # Two complete side walls would fight for depth at grazing angles.
        for k in (1, 2):
            side(a[k], b[k], min(heights), max(heights), shade)
        for k in (0, 3):
            side(a[k], b[k], 0, walk, shade)
        previous, a = heights, b
    # On the upper cut the last 200 mm already belong to the gallery lip.
    top = 2800 if level == '2' else 3000
    for k, height in enumerate(previous):
        if height < top:
            side(a[k], a[k + 1], height, top, shade)
    kept = indices.ravel().tolist() + extra
    return list(points), kept + order[common:], len(kept), plain + len(kept) - common


def row_colour(triangle):
    # The visitor's seven warm tread shades, applied to the 375 mm
    # Revit rows. The flush first strip shares the flat floor's paint.
    if np.ptp(triangle[:, 1]):
        return 0xdab069
    shades = (0xffce7c, 0xf7af52, 0xf8b65f, 0xf9bd6a, 0xfbc373, 0xfcc97c, 0xfdcf84, 0xfed58b)
    return shades[min(7, round(int(triangle[0, 1]) / 375))]


def agora_gallery(level, master, faces, vertices, order, common, plain, drawing_xy, mesh_writer, frames):
    if level != '2':
        return vertices, order, common, plain
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    gallery = horizontal(detail[(detail[:, :, 1] == 3000).all(1)], 3000, [WALK, TEACHING])
    if not 344e6 < gallery.area < 345e6:
        raise ValueError('Recheck the split-level deck above the Agora theatres.')
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    _, panel, _, rim = mesh_writer(points, frames['indices'])

    # Original Floor 2 plate coordinates are relative to the 4.4 m
    # storey. Carry the walking tint through the upper lobby and both
    # stair landings, below the 30 mm thresholds and clear of the shaft.
    plates = sh.get_parts(horizontal(faces[(faces[:, :, 1] == 25).all(1)], 25, [0xf7f7f5]))
    for x, z, area in [(-20784, 74122, 16.247), (-18632, 73392, 25.019),
                       (-1021, 54201, 4.366), (6717, 80422, 4.563)]:
        plate, = plates[sh.contains_xy(plates, x, z)]
        if abs(plate.area - area * 1e6) > 5000:
            raise ValueError('Recheck the Agora upper landings.')
        cap(plate, 4428, WALK)

    def partitions(lid, height, doors, keys):
        spans = openings(master, height, doors, drawing_xy)
        parts = sections_at(master, lid, height, keys | set(doors.values()), drawing_xy)
        walls = sh.union_all(list(parts.values()), grid_size=1)
        if height == 3000:
            # The projection rooms sit on the deck. The theatre walls
            # along the open returns extend past its curved edge.
            returns = sections_at(master, lid, height, {1289238, 1288158, 1768278, 798612, 800287}, drawing_xy)
            walls = sh.union_all([sh.intersection(walls, gallery, grid_size=1), *returns.values()], grid_size=1)
        # The 07-276 curtain wall has a continuous sill through the leaves.
        # Cut through its full depth and keep the end faces off the jambs.
        cuts = sh.union_all([s.buffer(220, cap_style='flat') for s in spans])
        walls = polygons(sh.difference(walls, cuts.buffer(3, join_style='mitre'), grid_size=1))
        cap(walls, height + 610, WALL)
        edge(walls, height, height + 610, SIDE)
        for span in spans:
            if height == 3000 and not gallery.covers(span):
                raise ValueError('Upper theatre threshold outside the Agora gallery.')
            leaf = sh.set_precision(span.buffer(75, cap_style='flat'), 1)
            cap(span.buffer(140, cap_style='flat'), height + 30, WALK)
            cap(leaf, height + 43, 0x9ecbf1)
            panel(leaf, height + 600, 0x9ecbf1)
            rim(leaf, height + 43, height + 600, 0x84abcb)

    partitions(1425915, 3000, GALLERY, {
        1288401, 1288519, 1288693, 1287946, 1287911, 1287803, 1288577, 1288610,
        1283409, 1283940, 1284000, 1465366, 1774989, 1955027, 1955253,
    })
    # Lift 07-224 opens on the opposite side at the upper entry.
    # Use both measured jamb gaps. The drawing doesn't confirm service.
    partitions(694, 4400, ENTRY, {
        1280884, 1281140, 1282654, 1282802, 1282883, 1283077, 1473187,
        1281269, 1289284, 1289325,
        1469914, 1955533, 1955871,
        1287055, 1285854, 1286357,
    })
    # Four gaps between the gallery rails are occupied by the actual
    # columns, not additional openings into the central stair.
    posts = sections_at(master, 1425915, 3000, {1752691, 1752983, 1753033, 1776022}, drawing_xy)
    for post in posts.values():
        cap(post, 4110, WALL)
        edge(post, 3000, 4110, SIDE)
    bay = sh.Polygon([(-16578, 76719), (-15954, 78863), (-14132, 78332), (-14756, 76188)])
    cap(bay, 4438, 0xf1f2f4)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
