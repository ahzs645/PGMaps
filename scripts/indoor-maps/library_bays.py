"""Service bays, facade boxes and the project room on 05 Libr LVL 1. Units are mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALL, sections_at
from room_walls import horizontal, polygons


# Revit low section 311. The DWG has no door into either of these bays.
# The two jambs at the lift must remain separate.
LIFT = {899889, 335829, 335696, 1892150, 1892200, 1892283, 1892424, 1892516, 1892554}
SHAFT = {1891507, 1891602, 1891690, 1891768, 1891807}
OFFICES = {335231, 335415, 894784, 975814, 975818, 975822, 1578485, 334807, 630495, 630266}
# Short partition on the lift approach and the end of the angled facade.
RETURNS = {895125, 335029}
BOXES = ((2437509, 2437541, 2437572), (2437385, 2437417, 2437449),
         (2437239, 2437277, 2437330), (2437093, 2437129, 2437173))


def project_rooms(faces, caps, rooms, cap, edge):
    # A single visitor plate runs under both rooms, past the two columns
    # and into the stair enclosure. Follow its actual inner wall edges.
    # The back partition on the DWG steps at the large column.
    flat = faces[(faces[:, :, 1] == 1025).all(1) & (faces[:, :, 0].min(1) < 39000)
                 & (faces[:, :, 0].max(1) > 27000) & (faces[:, :, 2].max(1) > 10000)
                 & (faces[:, :, 2].min(1) < 22000)]
    pieces = sh.get_parts(horizontal(flat, 1025, [PLATE]))
    plate, = pieces[sh.contains_xy(pieces, 34797, 16033)]
    if not 49.20e6 < plate.area < 49.30e6 or not sh.contains_xy(plate, 29617, 16661):
        raise ValueError('Recheck the shared plate under 05-135C and 05-116.')
    # Close sub-millimetre tessellation seams. Keep both round posts and
    # all four door thresholds outside the coloured and selectable tops.
    plate = plate.buffer(1, join_style='mitre').buffer(-1, join_style='mitre')
    clear = sh.difference(plate, sh.union(caps, horizontal(flat, 1025, [0x9ecbf1])), grid_size=1)
    for name, anchor, a, b, width in [
            ('05-135C', (34797, 16033), (30400, 18431), (36290, 20094), 80),
            ('05-116', (29617, 16661), (28959, 18172), (30370, 18570), 120)]:
        line = sh.LineString([a, b])
        # Stop at the inside face. The other end of each line terminates
        # in the common post, leaving no connection between these rooms.
        back = line.buffer(width, single_sided=True)
        pieces = sh.get_parts(sh.difference(clear, line.buffer(1000, single_sided=True), grid_size=1))
        room, = pieces[sh.contains_xy(pieces, *anchor)]
        if room.interiors or not room.is_valid:
            raise ValueError(f'Recheck the wall returns of {name}.')
        rim = polygons(sh.difference(back, caps, grid_size=1))
        cap(rim, 610, WALL)
        edge(rim, 25, 610, SIDE)
        cap(room, 600, 0xf1f2f4)
        edge(room, 25, 600, 0xcecfd0)
        rooms[name] = [1600, [np.asarray(room.exterior.coords[:-1], int).ravel().tolist()]]


def library_bays(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level != '1':
        return vertices, order, common, plain

    sections = sections_at(master, 311, 0, LIFT | SHAFT | OFFICES | RETURNS | set().union(*BOXES), drawing_xy)
    # Rendering places the visitor's first-floor vertices 1000 mm below
    # the datum of the Library's own floor. Select only horizontal plates.
    nearby = faces[(faces[:, :, 1] == 1025).all(1) & (faces[:, :, 0].max(1) > 49000)
                   & (faces[:, :, 2].min(1) < -26000)]
    plates = sh.get_parts(horizontal(nearby, 1025, [PLATE]))

    def bay(x, z, area):
        shape, = plates[sh.contains_xy(plates, x, z)]
        if abs(shape.area - area * 1e6) > 5000:
            raise ValueError('Recheck the closed Library bays on Floor 1.')
        return shape

    # Use precisely the enclosed floor areas. Never extend the walking
    # tint through a shaft or invent a room number or picking surface.
    lift = bay(52521, -32193, 4.270)
    office = bay(65092, -33339, 29.516)
    # A double partition abuts the round post between 05-155 and 05-152.
    # Fill the thin space between its leaves, keeping the post profile.
    back = sh.union_all([sections[key] for key in (975814, 975818, 975822)]).convex_hull
    # The lift has two skins with a 60 to 120 mm gap. Join only these
    # sections, preserving the full 1064 mm opening and the shaft itself.
    skins = sh.union_all([sections[key] for key in sorted(LIFT | SHAFT)])
    shaft = skins.buffer(65, join_style='mitre').buffer(-65, join_style='mitre')
    walls = [sections[key] for key in sorted(OFFICES | RETURNS)] + [back, shaft]
    # Four closed projections along the exam rooms. The fourth follows
    # the angled end wall of 05-156B, so preserve its irregular interior.
    for a, b, c in BOXES[:3]:
        walls.append(sh.union_all([sections[a], sections[b], sections[c]]).convex_hull)
    walls.extend(sections[key] for key in BOXES[3])
    walls.append(bay(81682, -32538, 1.067))

    # Keep original visitor caps and the previously restored shaft walls.
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    original = faces[(faces[:, :, 1] == 1610).all(1) & ~np.isin(np.arange(len(faces)) * 3, omit)]
    caps = sh.union(horizontal(original, 1610, [WALL]),
                    horizontal(detail[(detail[:, :, 1] == 610).all(1)], 610, [WALL]), grid_size=1)
    parts = polygons(sh.difference(sh.union_all(walls, grid_size=1), caps, grid_size=1))
    enclosed = polygons(sh.difference(sh.union(lift, office), sh.union(caps, parts), grid_size=1))
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    cap(parts, 610, WALL)
    edge(parts, 0, 610, SIDE)
    cap(enclosed, 600, 0xcecfd0)
    edge(enclosed, 25, 600, SIDE)
    project_rooms(faces, caps, rooms, cap, edge)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
