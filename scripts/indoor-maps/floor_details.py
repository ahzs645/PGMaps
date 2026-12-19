"""Display-only additions for the web cutaway. Inputs are pinned by prepare-exterior.py."""
import gzip
import json
import struct
from hashlib import sha256

import numpy as np
import shapely as sh

from room_master import FLOORS
from room_walls import PRINTING, floor_walls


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


def facility_outlines(page):
    """Public Sport Centre and lab destinations have no individual colour fills.
    Return enclosed cells only. The viewer pairs them with public destination points."""
    data = json.loads((page / 'facility-floors.json').read_bytes())
    result = {}
    for floor in data['floors']:
        walls = sh.polygons(np.array(floor['walls']).reshape(-1, 4, 2) * 100)
        doors = sh.linestrings(np.array(floor['doors']).reshape(-1, 2, 2) * 100)
        plate = sh.union_all(sh.polygons(np.array(floor['fill']).reshape(-1, 3, 2) * 100))
        barriers = sh.union_all([*walls, *sh.buffer(doors, 110)])
        # Close drafting gaps smaller than the decimetre grid at either end.
        cells = plate.difference(barriers.buffer(100, join_style='mitre'))
        result[floor['id']] = [rings(p.buffer(90, join_style='mitre')) for p in sh.get_parts(cells)
                               if p.area > 1000000]
    return result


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
    return (offsets * 3).tolist(), slopes, aisles


def cutaway(model, height, panels, additions, slopes, aisles):
    """Native cut walls, stair treads, guards and optional theatre details."""
    points, indices = {}, []

    def add(triangle, colour):
        for x, y, z in triangle:
            key = (int(x), int(y), int(z), colour)
            indices.append(points.setdefault(key, len(points)))

    def cap(footprint, y, colour):
        for face in sh.get_parts(sh.constrained_delaunay_triangles(footprint)):
            add([(round(x), y, round(z)) for x, z in face.exterior.coords[:-1]], colour)

    def edge(footprint, base, top, colour):
        for ring in sh.get_rings(sh.get_parts(footprint)):
            for (x, z), (u, v) in zip(ring.coords, ring.coords[1:]):
                add([(x, base, z), (u, base, v), (x, top, z)], colour)
                add([(x, top, z), (u, base, v), (u, top, v)], colour)

    # The floor layer starts with fresh depth. A solid slab in the exterior
    # cannot occlude a lower run once it has been added to this drawing.
    slab = slab_top(model['slabs'], height)
    sh.prepare(slab)
    opening = None
    depth = 0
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
        cap(sh.intersection(lower, opening, grid_size=1), 0, 0xaac3ce)
        edge(opening, 0, height, 0x819ba9)
        landing = sh.intersection(gallery, opening, grid_size=1)
        cap(landing, 3000, 0xc6d8de)
        edge(landing, 2800, 3000, 0x7895a5)

    for y, walls, office, stair_edge in additions:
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

    heads = []
    for panel in panels:
        low, high = panel[:, :, 1].min(), panel[:, :, 1].max()
        if not height <= low < height + 100 or high < height + 610:
            continue
        # The public wall cut is 610 mm high. Retain the line of glass
        # between its mullions at the same height.
        heads.append(sh.multipoints(panel.reshape(-1, 3)[:, [0, 2]]).convex_hull)
        for tri in panel.copy():
            tri[:, 1] = np.where(tri[:, 1] == low, height, height + 610)
            add(tri, 0x8bbac7)
    if heads:
        # Bridge the mullions with a continuous cut edge.
        cap(sh.union_all(sh.buffer(heads, 75, join_style='mitre')), height + 615, 0x557e8c)
    # Floor 1 starts a metre below the Revit datum. In flat mode extend
    # each yellow top through the aisles. Keep the real slopes with the
    # stepped seating. The connecting stairs are independent of this mode.
    common = len(indices)
    for aisle in aisles:
        cap(aisle, -400, 0xffce7c)
        edge(aisle, -1000, -400, 0xdab069)
    plain = len(indices)
    for tri in slopes:
        add([(x, y - 1000, z) for x, y, z, _ in tri], 0xd3d6d4)
    if opening is not None:
        for tri in model['theatre-rows']:
            add(tri, 0xb8ced7 if np.ptp(tri[:, 1]) == 0 else 0x7895a5)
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


def write_details(page, archive, model, panels, drawing, master):
    report = []
    for level, height, group in zip(FLOORS, (-2200, 1000, 4400, 7400, 10400), master['floors'], strict=True):
        data = archive.read(next(n for n in archive.namelist() if n.startswith(f'assets/{level}-')))
        raw = gzip.decompress(data)
        _, vertices, indices, shared, plain = struct.unpack_from('<5I', raw)
        labels = json.loads(raw[20 + 16 * vertices + 4 * indices:])
        faces = drawing(archive, level)
        rooms, cells = outlines(faces[:plain // 3], labels)
        reviewed = []
        omit = overhead_returns(model, height, faces)
        additions = list(floor_walls(master, group, faces, plain, reviewed, omit))
        report.extend((level, *row) for row in reviewed)
        for y, _, office, _ in additions:
            if office is not None:
                for number in sorted(PRINTING):
                    rooms[number] = [y - round(group['elevationFeet'] * 304.8) + 600, rings(office)]
        slopes, aisles = [], []
        if level == '1':
            offsets, slopes, aisles = theatre_aisles(faces[:shared // 3], rooms)
            omit.extend(offsets)
        points, order, common, solid_end, depth = cutaway(model, height, panels, additions, slopes, aisles)
        # Length-prefixed indexed drawing, then the matching tile hash and
        # picking rings. The basement has no stair descending below it.
        extra = dict(tile=sha256(data).hexdigest(), rooms=rooms, cells=cells, overhead=omit)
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
        (page / f'floor-details-{level}.bin').write_bytes(gzip.compress(packet, mtime=0))
    (page / 'facility-cells.json').write_text(json.dumps(facility_outlines(page), separators=(',', ':')) + '\n')
    return report
