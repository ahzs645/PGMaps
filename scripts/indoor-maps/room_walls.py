"""Match exposed visitor floors to physical wall sections from the pinned RVT."""

import numpy as np
import shapely as sh

from room_master import projector


PRINTING = {'07-249', '07-252', '07-253'}


def horizontal(flat, y, colours=None):
    rows = flat[flat[:, 0, 1] == y]
    if colours:
        rows = rows[np.isin(rows[:, 0, 3], colours)]
    triangles = sh.polygons(rows[:, :, [0, 2]])
    return sh.union_all(triangles[sh.area(triangles) > 0], grid_size=1)


def polygons(shape):
    # Contacts at a corner or along an edge can also return lines and points.
    return sh.union_all([p for p in sh.get_parts(shape) if p.area], grid_size=1)


def exposed_rooms(master, group, level, project, exposed):
    """Use records to find where to look. Never extrude a label's source outline."""
    elevation = level['elevationFeet']
    records = {r['key']: r for r in master['records']
               if r['levelId'] in group['levelIds'] and abs(r['elevationFeet'] - elevation) < 0.001
               and r['number'] and not (r['stair'] or r['circulation'] or r['access'] == 'staff')}
    native = next(l for l in master['nativeExploreMapping']['levels'] if l['levelId'] == level['id'])
    areas = {}
    office = None
    sh.prepare(exposed)
    for region in native['regions']:
        keys = records.keys() & set(region['roomKeys'])
        if not keys:
            continue
        cell = project(region)
        # The three Printing Office numbers belong to one connected native
        # region. Keep the partial walls and measured thresholds in its ring.
        if PRINTING == {records[key]['number'] for key in keys}:
            if len(region['roomKeys']) != 3 or region['exposedFloorEdgeFeet'] or office is not None:
                raise ValueError('Recheck the Printing Office boundary.')
            office = cell
        for key in keys:
            room = records[key]
            scope = cell.intersection(project(room))
            if scope.area and exposed.intersects(scope) and exposed.intersection(scope).area > scope.area / 2:
                areas.setdefault(room['number'], []).append(scope)
    return {n: sh.union_all(parts, grid_size=1) for n, parts in areas.items()}, office


def straight_joins(wall, plate, tree):
    """Find opposing ends of the same 190 mm wall along a floor edge.
    Require a single continuous Revit section through both ends."""
    boundary = plate.boundary
    ends = []
    for face in sh.get_parts(wall):
        corners = np.array(face.exterior.coords)
        segments = np.diff(corners, axis=0)
        lengths = np.linalg.norm(segments, axis=1)
        for i in np.flatnonzero(abs(lengths - 190) <= 4):
            centre = corners[i] + segments[i] / 2
            x, z = segments[i] / lengths[i]
            normal = np.array([-z, x])
            ends.append((centre, -normal if face.exterior.is_ccw else normal))
    if not ends:
        return
    points = sh.points([point for point, _ in ends])
    index = sh.STRtree(points)
    for i, (start, normal) in enumerate(ends):
        for j in index.query(points[i], predicate='dwithin', distance=225):
            if j <= i:
                continue
            end, other = ends[j]
            delta = end - start
            depth = delta @ normal
            if depth < 3 or other @ normal > -0.999 or np.linalg.norm(delta - depth * normal) > 4:
                continue
            axis = sh.LineString([start - normal * 12, end + normal * 12])
            if axis.distance(boundary) > 190:
                continue
            strip = axis.buffer(95, cap_style='flat')
            hits = tree.query(strip, predicate='intersects')
            if any(tree.geometries[k].buffer(95).covers(axis) for k in hits):
                yield strip


def clipped_front(start, outward, direction, wall, tree):
    """Beside the curved Agora steps one front ends short of its corner.
    Locate the facing 190 mm end, then verify the extension against the
    model before checking the return itself."""
    zone = sh.Polygon([start + outward * x + direction * y
                       for x, y in ((0, 101), (550, 101), (550, 1000), (0, 1000))])
    for line in sh.get_parts(wall.boundary.intersection(zone)):
        for a, b in zip(line.coords, line.coords[1:]):
            segment = np.subtract(b, a)
            if abs(abs(segment @ outward) - 190) > 4 or abs(segment @ direction) > 4:
                continue
            corner = start + outward * (((np.add(a, b) / 2) - start) @ outward)
            axis = sh.LineString([start, corner])
            front = axis.buffer(95, cap_style='square')
            hits = tree.query(front.buffer(10), predicate='intersects')
            material = sh.union_all(tree.geometries[hits], grid_size=1)
            if any(piece.buffer(105).covers(axis) for piece in sh.get_parts(material)):
                return corner, front


def facade_returns(wall, plate, tree, stair_front, replaced):
    """Join both ends of a projecting wall back to the facade. A short
    isolated cap alone is insufficient evidence. Require native material
    along both missing sides, between the two existing visitor faces."""
    boundary = plate.boundary
    for face in sh.get_parts(wall):
        if not 60000 < face.area < 340000 or face.distance(boundary) > 180:
            continue
        box = face.minimum_rotated_rectangle
        if face.area < 0.99 * box.area:
            continue
        corners = np.array(box.exterior.coords[:4])
        segments = np.roll(corners, -1, axis=0) - corners
        lengths = np.linalg.norm(segments, axis=1)
        width, span = lengths.min(), lengths.max()
        if abs(width - 190) > 4 or span < 450:
            continue
        along = segments[lengths.argmax()] / span
        normal = np.array([-along[1], along[0]])
        centre = np.array(face.centroid.coords[0])
        for direction in (normal, -normal):
            # The visitor centres one cap over the Agora's bottom tread.
            # Start both arms at the outside of the actual Revit wall.
            offset = 0
            if stair_front is not None and face.intersects(stair_front):
                offset = ((sh.get_coordinates(stair_front) - centre) @ direction).min()
                if not 0 < offset < width / 2:
                    continue
                # The wall and run 1460781 are rounded independently.
                # Leave one millimetre for each at their shared edge.
                offset += 2
            sides = []
            extension = None
            for end in (-1, 1):
                start = centre + along * end * (span - width) / 2
                ray = sh.LineString([start + direction * 101, start + direction * 1000])
                stop = wall.intersection(ray)
                if not stop.length and extension is None:
                    clipped = clipped_front(start, along * end, direction, wall, tree)
                    if clipped:
                        start, extension = clipped
                        stop = wall.intersection(sh.LineString([start + direction * 101, start + direction * 1000]))
                if not stop.length:
                    break
                distance = stop.distance(sh.Point(start))
                if distance < width:
                    break
                # Match the visitor's wall thickness. Check material in
                # the gap itself, excluding the cap and the opposite wall.
                side = sh.Polygon([start + along * w + direction * t
                                   for w, t in ((-95, offset), (95, offset), (95, distance + 8), (-95, distance + 8))])
                gap = side.difference(wall)
                hits = tree.query(gap, predicate='intersects')
                # Neighbouring Revit sections share endpoints before
                # projection to the visitor's millimetre grid.
                material = sh.union_all(tree.geometries[hits], grid_size=1).buffer(1)
                # A narrow Revit return can run off centre in a 190 mm
                # display stroke. Require one continuous section spanning
                # the gap from the cap's inner face, allowing 20 mm at joins.
                if not any(np.ptp(sh.get_coordinates(part) @ direction) >= distance - 95 - 20
                           for part in sh.get_parts(gap.intersection(material)) if part.area):
                    break
                sides.append(side)
            if len(sides) == 2:
                if offset:
                    # Take the display thickness towards the hall, then
                    # clip the entire corner against the visible treads.
                    replaced.append(face)
                    yield sh.Polygon(corners + direction * (offset + width / 2))
                if extension is not None:
                    yield extension
                yield from sides
                break


def glazed_wall(reference, tree, wall, replaced, elements):
    """Replace the fragmented inner stroke along the Building 09 windows."""
    first, last, host = (reference[k] for k in elements)
    span = sh.union_all([first, last]).convex_hull
    # Require the entire span, including the piers between panels, to be
    # solid at the low cut. Allow one grid unit at shared panel edges.
    sections = tree.geometries[tree.query(span, predicate='intersects')]
    if not sh.union_all(sections).buffer(1).covers(span):
        raise ValueError('Recheck the continuous sill in Building 09.')
    # Only retire isolated pieces entirely within half a display stroke
    # of the sill. Keep the parallel outer stroke and both room tops.
    inner = span.buffer(95, join_style='mitre')
    retired = [part for part in sh.get_parts(wall) if inner.covers(part)]
    if not retired:
        raise ValueError('Missing Building 09 window strokes.')
    replaced.extend(retired)
    # Finish at the adjoining pier where the glazing changes alignment.
    pier, = (p for p in sh.get_parts(host) if p.distance(first) < 1)
    return sh.union_all([span, pier], grid_size=1)


def wall_sections(master, level, project, areas, plate, wall, patches):
    """Keep actual wall and column material bordering a flat room. A wall
    shared with an already raised room can have either face exposed."""
    # The 0.1 ft slice is above the local slab and below window sills. The
    # archive also has a 4 ft slice which can cut a different split level.
    low = level['elevationFeet']
    pieces = []
    requested = {e for patch in patches for e in patch['elements']}
    reference = {}
    for source in ('nativeMaterialSections', 'nativeMaterialSectionSupplement'):
        for cut in master[source]['levels']:
            if cut['levelId'] != level['id'] or abs(cut['cutElevationFeet'] - low - 0.1) > 0.001:
                continue
            for section in cut['sections']:
                if section['kind'] not in ('wall', 'column') or (section['topElevationFeet'] - low) * 304.8 < 610:
                    continue
                parts = [project({'ringsFeet': rings}) for rings in section['partsFeet']]
                pieces.extend(parts)
                element = section['nativeElementId']
                if element in requested:
                    reference[element] = sh.union_all(parts)
    if requested - reference.keys():
        raise ValueError(f'Missing Revit section on level {level["id"]}.')
    # Use the room neighbourhood only to limit the extent of long walls
    # through adjacent suites. Every emitted face needs Revit material and
    # support on this exact visitor floor.
    nearby = sh.union_all(sh.buffer(list(areas.values()), 400, join_style='mitre'), grid_size=1)
    tree = sh.STRtree(pieces)
    candidates = tree.query(nearby, predicate='intersects')
    material = sh.union_all([pieces[i] for i in candidates], grid_size=1)
    supported = sh.intersection(polygons(sh.intersection(material, nearby, grid_size=1)), plate, grid_size=1)
    replaced = []
    additions = [polygons(supported)]
    stair_front = None
    sections = {}
    for patch in patches:
        elements = patch['elements']
        if patch['kind'] == 'glazed-sill':
            additions.append(glazed_wall(reference, tree, wall, replaced, elements))
        elif patch['kind'] == 'stair-front':
            stair_front = reference[elements[0]]
        else:
            sections[patch['id']] = reference[elements[0]]
    additions.extend(straight_joins(wall, plate, tree))
    additions.extend(facade_returns(wall, plate, tree, stair_front, replaced))
    if stair_front is not None and len(replaced) != 1:
        raise ValueError('Expected one cap at the curved Agora steps.')
    return sh.union_all(additions, grid_size=1), replaced, stair_front, sections


def replaced_faces(faces, local, replaced):
    """Omit only complete wall triangles on this storey, including vertical sides."""
    candidates = np.flatnonzero(np.isin(faces[:, 0, 3], [0xdeded9, 0xa3a3a0])
                                & np.isin(faces[:, :, 1], [local, local + 610]).all(axis=1))
    xy = faces[candidates][:, :, [0, 2]]
    old = sh.union_all(replaced).buffer(1)
    inside = sh.contains_xy(old, xy[:, :, 0], xy[:, :, 1])
    return (3 * candidates[inside.all(axis=1)]).tolist()


def add_section(name, section, plate, walls, protected, tint, office):
    """Expose only omitted Revit material clear of paths, rooms, treads and doors."""
    blocked = sh.union_all([protected, walls, tint, office], grid_size=1)
    piece = polygons(section.intersection(plate).difference(blocked))
    visible = [p for p in sh.get_parts(piece) if not p.buffer(-12).is_empty]
    if not visible:
        raise ValueError(f'{name}: no clear wall material on this floor.')
    return sh.union_all([walls, *visible], grid_size=1)


def floor_walls(master, group, faces, plain, report, omit, patches):
    project = projector(master['alignment'])
    # Use one plan to find the footprint. The visitor duplicates some
    # walls in the stepped theatre variant, so retire faces in both.
    plan = faces[:plain // 3]
    flat = plan[np.ptp(plan[:, :, 1], axis=1) == 0]
    base = round(group['elevationFeet'] * 304.8)
    for level in master['nativeLevels']:
        lid = level['id']
        if lid not in group['levelIds']:
            continue
        height = round(level['elevationFeet'] * 304.8)
        local = height - base
        plate = horizontal(flat, local + 5, [0xf7f7f5])
        local_patches = [p for p in patches if p['level'] == lid and p['enabled']]
        if plate.is_empty and local_patches:
            raise ValueError(f'No exposed plate for wall patch on level {lid}.')
        if plate.is_empty:
            continue
        raised = horizontal(flat, local + 600)
        tint = horizontal(flat, local + 25, [0xf7f7f5, 0xdcebf2])
        exposed = sh.difference(tint, raised, grid_size=1)
        areas, office = exposed_rooms(master, group, level, project, exposed)
        # Retain the visitor's door plates and every native door opening.
        doors = sh.union_all([project({'ringsFeet': [door['footprintFeet']]})
                              for door in master['doors']
                              if door['levelId'] == lid and door.get('footprintFeet')], grid_size=1)
        steps = plan[np.isin(plan[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9])
                     & (plan[:, :, 1].max(axis=1) >= local)
                     & (plan[:, :, 1].min(axis=1) <= local + 610)]
        stairs = polygons(sh.union_all(sh.polygons(steps[:, :, [0, 2]]), grid_size=1))
        wall = horizontal(flat, local + 610, [0xdeded9])
        combined, replaced, stair_front, sections = wall_sections(
            master, level, project, areas, plate, wall, local_patches)
        if replaced:
            omit.extend(replaced_faces(faces, local, replaced))
            retired = set(replaced)
            wall = sh.multipolygons([part for part in sh.get_parts(wall) if part not in retired])
        protected = sh.union_all([raised, wall, doors, stairs,
                                  horizontal(flat, local + 25, [0x9ecbf1])], grid_size=1)
        visible = sh.difference(combined, protected, grid_size=1)
        # Discard millimetre-wide seams where an existing room top abuts a wall.
        walls = sh.union_all([p for p in sh.get_parts(visible) if p.area and not p.buffer(-12).is_empty],
                             grid_size=1)
        if office is not None:
            if not PRINTING.issubset(areas) or not plate.covers(office) or office.intersects(raised):
                raise ValueError('Recheck the Printing Office floor and neighbouring blocks.')
            office = sh.difference(office, protected, grid_size=1)
            if office.geom_type != 'Polygon':
                raise ValueError('The Printing Office must remain connected.')
        for name, section in sections.items():
            walls = add_section(name, section, plate, walls, protected, tint, office)
        for number, area in sorted(areas.items()):
            report.append((number, height, round(walls.intersection(area.buffer(400)).area / 1e6, 3)))
        # The first two visitor treads stopped at the old wall. Only the
        # newly exposed part of its footprint can take Revit tread ends.
        stair_edge = None
        if stair_front is not None:
            # Round once, after intersecting the tread at its actual rise.
            stair_edge = replaced[0].difference(protected).difference(walls)
        yield height, walls, office, stair_edge
