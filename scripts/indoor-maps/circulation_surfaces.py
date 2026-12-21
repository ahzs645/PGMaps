"""Shared campus cutaway repairs. Plan units and elevations are millimetres."""
import numpy as np
import shapely as sh

from corridor_finishes import threshold_faces
from room_master import projector
from room_recesses import room_faces
from room_walls import horizontal, polygons
from vestibules import polygon


WALK = 0xdcebf2
PLATE = 0xf7f7f5
WALL = 0xdeded9
SIDE = 0xa3a3a0
# Native cut level and visitor datum for each floor served by Lift 03.
LEVELS = {'1': (311, 0), '2': (694, 4400), '3': (400176, 7400), '4': (402367, 10400)}


def sections_at(master, lid, height, wanted, drawing_xy):
    """Keep every part of each reviewed low cut, including split door jambs."""
    align = master['alignment']
    project = projector(align)
    sections = {}
    for source in ('nativeMaterialSections', 'nativeMaterialSectionSupplement'):
        for cut in master[source]['levels']:
            if cut['levelId'] != lid or abs(cut['cutElevationFeet'] - height / 304.8 - .1) > .001:
                continue
            for section in cut['sections']:
                key = section['nativeElementId']
                if key not in wanted:
                    continue
                if section['kind'] not in ('wall', 'column') or section['topElevationFeet'] * 304.8 < height + 610:
                    raise ValueError('Recheck the height of the reviewed section.')
                parts = [project({'ringsFeet': r}) for r in section['partsFeet']]
                part = sh.transform(sh.union_all(parts), lambda xy: drawing_xy(xy, align).astype(float))
                # Rounding thin pane edges to millimetres can collapse a
                # return onto itself. Repair before the fixed-grid union.
                sections.setdefault(key, []).append(part if part.is_valid else part.buffer(0))
    if sections.keys() != wanted:
        raise ValueError('Missing reviewed low sections.')
    return {key: sh.union_all(parts, grid_size=1) for key, parts in sections.items()}


def low_sections(master, level, drawing_xy):
    """Match the reviewed bay to the same five wall sections on every stop."""
    lift, = [c for c in master['connectors'] if c['id'] == 'unbc-03-lift']
    shaft = set(lift['reviewedShaft']['wallElementIds'])
    lid, height = LEVELS[level]
    if len(shaft) != 5 or lid not in {e['levelId'] for e in lift['entrances']}:
        raise ValueError('Recheck the Lift 03 stops and doorway.')
    wanted = shaft.copy()
    if level == '1':
        wanted.update({701745, 999483, 999487, 999491, 999495, 1572806, 1572965})  # lift return and plinths
        wanted.update({1575806, 744033, 744081})  # shared corner by 07-116
    sections = sections_at(master, lid, height, wanted, drawing_xy)
    walls = sh.union_all([sections[k] for k in sorted(shaft)], grid_size=1)
    # The marker is on the lobby side. Keep the full clear width between
    # the two jambs and the approach into the shaft, including on upper floors.
    throat = sh.LineString([(55868, 127094), (57500, 126619)]).buffer(450)
    if walls.intersects(throat) or not 1.68e6 < walls.area < 1.77e6:
        raise ValueError('Recheck the Lift 03 entrance.')
    if level == '1':
        walls = walls.union(sections[701745])
    return walls, sections


def lounge(faces, sections, omit):
    """The three isolated upper plates in 07-203A are closed on the lower plan."""
    mask = ((faces[:, 0, 3] == PLATE) & np.isin(faces[:, :, 1], [2005, 2025]).all(axis=1)
            & (faces[:, :, 0].min(1) > 15000) & (faces[:, :, 0].max(1) < 27000)
            & (faces[:, :, 2].min(1) > 24000) & (faces[:, :, 2].max(1) < 31500))
    ids = np.flatnonzero(mask)
    plates = horizontal(faces[ids], 2005)
    if (sh.get_num_geometries(plates) != 3 or abs(plates.area - 15514000) > 2000
            or set(3 * ids).intersection(omit)):
        raise ValueError('Recheck the three raised areas beside 07-203A.')
    # Keep the two round column profiles. The eastern plate abuts a
    # closed rectangular chase. Fill only the inside of its measured walls.
    chase = sh.union_all([sections[k] for k in (999483, 999487, 999491, 999495)], grid_size=1)
    if chase.geom_type != 'Polygon' or len(chase.interiors) != 1:
        raise ValueError('Recheck the closed chase beside 07-203A.')
    chase = sh.Polygon(chase.exterior)
    solid = sh.union_all([plates, chase, sections[1572806], sections[1572965]], grid_size=1)
    support = horizontal(faces[(faces[:, :, 1] == 1005).all(axis=1)], 1005, [PLATE])
    if not support.buffer(2).covers(solid):
        raise ValueError('Missing support under the Agora plinths.')
    omit.extend((ids * 3).tolist())
    return solid


def office_corners(faces, sections, cells, omit):
    """Cut the stray wall strip off 07-116. Finish each office to its own wall faces."""
    # The round post crosses the wall. A second, boxed return abuts it
    # in 07-115. Continue the two measured dividers through these cuts.
    post = sections[1575806]
    box = sh.union_all([sections[k] for k in (744033, 744081)]).minimum_rotated_rectangle
    if not 190000 < post.area < 205000 or not 90000 < box.area < 95000:
        raise ValueError('Recheck the column and service box at 07-116.')
    support = horizontal(faces[(faces[:, :, 1] == 1005).all(axis=1)], 1005, [PLATE])
    for start, end, corner, material, strip_area in (
            ((28476, -3408), (28317, -3899), (28593, -3821), post, 797457),
            ((28385, -4004), (28694, -4177), (28626, -3936), box, 0)):
        # Match the actual endpoints, independent of ring start and winding.
        matches = []
        for cell in cells:
            if cell[1] == 1600 and cell[3] == 0xc9b9ed and len(cell[4]) == 1:
                ring = list(map(tuple, np.reshape(cell[4][0], (-1, 2))))
                if start in ring and end in ring:
                    matches.append((cell, ring))
        (cell, ring), = matches
        old = polygon(cell[4])
        i = ring.index(start)
        ring = ring[i:] + ring[:i]
        j = ring.index(end)
        keep = max((ring[j:], ring[j:0:-1]), key=lambda arc: sh.Polygon([start, corner, *arc]).area)
        fixed = sh.Polygon([start, corner, *keep])
        removed = old.difference(fixed)
        if (not fixed.is_valid or not support.buffer(2).covers(fixed)
                or not material.buffer(45).covers(fixed.difference(old))
                or abs(removed.area - strip_area) > 1000):
            raise ValueError('Recheck the shared office corner and wall strip.')
        ids = room_faces(faces, faces[:, :, 1].max(1), 1600, old)
        if (not np.isin(faces[ids, 0, 3], [0xc9b9ed, 0xab9eca]).all()
                or abs(horizontal(faces[ids], 1600).area - old.area) > 6000
                or set(3 * ids).intersection(omit)):
            raise ValueError('Recheck the visitor tops at 07-115 and 07-116.')
        omit.extend((3 * ids).tolist())
        yield cell, fixed


def theatre_entries(master, faces, rooms, doors, frames, drawing_xy):
    """Draw both leaves of each 09-200 entry sequence as passage doors."""
    keys = {1521191, 1521197, 1522215, 1522217, 1522218, 1522219, 1522220,
            1522222, 1522223, 1522224, 1522225, 1522230}
    cuts = sections_at(master, 1450417, -1000, keys, drawing_xy)
    vestibules = sh.union_all([polygon(rooms[name][1]) for name in ('09-200-1', '09-200-2')])
    entries = {1947454, 1947502, 1947596, 1947618}
    inner = {1947502, 1947596}
    booth = 1947524
    align = master['alignment']
    project = projector(align)
    plates = threshold_faces(faces)
    centres = faces[plates[:, 2:4]][:, :, :, [0, 2]].mean((1, 2))
    spans, promote = {}, set()
    for door in master['doors']:
        if door['levelId'] != 1450417:
            continue
        key = int(door['id'].split(':')[-1])
        if key not in entries and key != booth:
            continue
        opening = project({'ringsFeet': [door['footprintFeet']]})
        span = sh.transform(opening, lambda xy: drawing_xy(xy, align).astype(float))
        i, = np.flatnonzero(np.linalg.norm(centres - span.centroid.coords[0], axis=1) < 4)
        offsets = set((3 * plates[i]).tolist())
        if (door['state'] != 'connected' or span.distance(vestibules) > 4
                or not offsets.issubset(doors if key in inner or key == booth else frames['offsets'])):
            raise ValueError('Recheck both sides of the theatre entrance.')
        if key in inner:
            promote.update(offsets)
        spans[key] = span
    if spans.keys() != entries | {booth} or len(promote) != 24:
        raise ValueError('Recheck the doors beside 09-204 and 09-205.')
    # The booth door stays a room sill. All five thresholds remain clear.
    doors[:] = [i for i in doors if i not in promote]
    frames['offsets'].extend(sorted(promote))
    openings = sh.union_all(list(spans.values()), grid_size=1)
    divider = {1522218, 1522219, 1522223, 1522224}
    def walls(ids):
        shape = sh.union_all([cuts[k] for k in sorted(ids)], grid_size=1)
        return polygons(shape.intersection(vestibules.buffer(290, join_style='mitre')).difference(openings))
    return walls(keys - divider), walls(divider), sh.union_all([spans[k] for k in sorted(inner)])


def turning_landing(master, level, drawing_xy):
    # The runs 1976652 and 1979174 are separate stairs in the export.
    # Their common landing is a floor slab, with a 50 mm rise from the
    # end of the first run to the start of the second.
    slab, = [p for p in master['walkingSupport']['floors'] if p['nativeElementId'] == 1980767]
    outline = projector(master['alignment'])(slab)
    if round(slab['elevationFeet'] * 304.8) != 3000 or not 4.33e6 < outline.area < 4.36e6:
        raise ValueError('Recheck the intermediate landing at 09-S301.')
    # Ascending visitor steps use the geographic projection. Descending
    # runs on Floor 2 use the local Revit plane directly.
    if level == '1':
        return sh.transform(outline, lambda xy: drawing_xy(xy, master['alignment']).astype(float))
    return sh.set_precision(outline, 1)


def stair_finishes(flat, detail, base):
    """Extend blue to the supported slab edge around stairs, never across a well."""
    steps = flat[np.isin(flat[:, 0, 3], [0xc8ded2, 0xbdd5c9])]
    tops = detail[np.isin(detail[:, 0, 3], [0xc8ded2, 0xbdd5c9, 0xbcd7d0, 0x90b6ae])]
    raw_tree = sh.STRtree(sh.polygons(flat[:, :, [0, 2]]))
    cut_tree = sh.STRtree(sh.polygons(detail[:, :, [0, 2]]))
    for y in np.unique(flat[flat[:, 0, 3] == WALK, 0, 1]):
        low = int(y) - 25
        # Include platforms and the descending treads at the edge of a well.
        runs = steps[(steps[:, 0, 1] >= low) & (steps[:, 0, 1] < low + 5400)]
        turns = tops[np.abs(tops[:, 0, 1] - base - low) < 5400]
        if not len(runs) and not len(turns):
            continue
        stairs = sh.union_all(sh.polygons(np.vstack([runs, turns])[:, :, [0, 2]]), grid_size=1)
        zone = stairs.buffer(500, join_style='mitre')
        near = flat[raw_tree.query(zone, predicate='intersects')]
        extra = detail[cut_tree.query(zone, predicate='intersects')]
        plate = horizontal(flat, low + 5, [PLATE])
        blue = horizontal(near, y, [WALK])
        if plate.is_empty or blue.is_empty:
            continue
        # Bare strips and neutral undercoats can show through the walking
        # finish. Protect room tops, thresholds, coloured finishes and walls.
        occupied = sh.union_all([horizontal(near[near[:, 0, 3] != PLATE], y),
                                 horizontal(near, low + 600), horizontal(near, low + 610)]
                                + [horizontal(extra, base + low + h) for h in (26, 600, 610)], grid_size=1)
        # Follow the actual rim of a stair opening even where an outer
        # guard separates the lip from the nearest blue floor. Never cap
        # the opening itself or infer a well from an arbitrary room hole.
        wells = [sh.Polygon(r) for p in sh.get_parts(plate) for r in p.interiors
                 if sh.Polygon(r).intersection(stairs).area > 1000000]
        limit = sh.union_all([blue, *wells]).buffer(360, join_style='mitre')
        strip = plate.intersection(zone).intersection(limit).difference(occupied)
        for part in sh.get_parts(polygons(strip)):
            if part.area > 500 and (part.distance(blue) < 2 or any(part.distance(w) < 2 for w in wells)):
                yield part, base + low + 26, WALK
