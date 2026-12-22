"""The split stair beside 03-1051 on CJMH Level 1. Display coordinates in mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALK, WALL, sections_at
from facade_details import cut_walls
from mccaffray_stairs import DOWN, POST, RAIL, handrail
from room_master import projector
from room_walls import horizontal, polygons


# The low wall sections of the boxed columns on either side of the
# seven-tread run. At the west corner the wall is itself the fourth side.
PIERS = ((483259, 483415, 2397261), (483524, 483525, 483526, 483527),
         (483723, 483724, 483725, 483726), (483737, 483738, 483739, 483740))


def mccaffray_entry(level, master, faces, omit, vertices, order, common, plain, rooms, cells,
                    drawing_xy, mesh_writer):
    if level != '2':
        return vertices, order, common, plain
    align = master['alignment']
    project = projector(align)

    def registered(item):
        return sh.transform(project(item), lambda xy: drawing_xy(xy, align))

    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    hidden = np.zeros(len(faces), dtype=bool)
    hidden[np.array(omit, dtype=int) // 3] = True
    prior = hidden.copy()
    replaced = np.zeros(len(detail), dtype=bool)

    # The three incoming flights use the native model frame. Shift the
    # treads, turn and their guards together to the visitor slab. The
    # original offset of about 140 mm put the upper rail inside the wall.
    ids = np.flatnonzero(np.isin(detail[:, 0, 3], [*DOWN, 0x628d87, RAIL, POST]))
    x, z = detail[ids][:, :, [0, 2]].mean(1).T
    ids = ids[(42400 < x) & (x < 48000) & (114000 < z) & (z < 124000)]
    incoming = detail[ids].copy()
    incoming[:, :, [0, 2]] = drawing_xy(incoming[:, :, [0, 2]].reshape(-1, 2), align).reshape(-1, 3, 2)
    replaced[ids] = True
    for tri in incoming:
        add(tri[:, :3], int(tri[0, 3]))
    flat = incoming[np.ptp(incoming[:, :, 1], axis=1) == 0]
    turn = horizontal(flat, 3000, DOWN)
    support, = (s for s in master['walkingSupport']['floors'] if s['nativeElementId'] == 1426532)
    shelf = registered(support)
    if not 43e6 < shelf.area < 45e6 or not 3e6 < turn.area < 5e6:
        raise ValueError('Recheck the intermediate landing at 03-S102.')
    # Complete the slab below the two short flights. The original
    # triangular joining face alone left the sides over the terrace.
    extent = polygons(sh.difference(shelf, turn, grid_size=1))
    cap(extent, 3000, 0xc6d8de)
    edge(extent, 2800, 3000, 0x7895a5)

    # The cutaway includes only the upper rails. Follow the exposed
    # stringer of the long run to its first nosing at the lower landing.
    handrail((43482, 3000, 118797), (45935, 176, 114335), add, edge)

    # Treads in the native display tile have a 50 mm nosing, leaving
    # open daylight behind the two short flights in an oblique view.
    # Give the display the same closed side profile as the stair above.
    runs = [r for r in master['stairDisplay']['sourceFlights'] if r['stairElementId'] in (1429108, 1430244)]
    if sorted(len(r['treads']) for r in runs) != [6, 7]:
        raise ValueError('Recheck the two upper branches of 03-S102.')
    for flight in runs:
        for step in flight['treads']:
            top = round(step['elevationFeet'] * 304.8)
            edge(registered({'ringsFeet': [step['ringFeet']]}), 3000, top - 50, 0x628d87)
    # Finish the two lips between the last modeled risers and the
    # visitor slab. Registration left 57 and 169 mm of daylight here.
    for lip in [
            [(45695, 121708), (46391, 120439), (46440, 120469), (45745, 121736)],
            [(43544, 123398), (44407, 123147), (44451, 123297), (43588, 123548)]]:
        apron = sh.Polygon(lip)
        cap(apron, 4425, WALK)
        edge(apron, 4350, 4425, 0x628d87)

    # The low wall slice crosses the stair head at the east branch.
    # Leave the full width of the stair open up to its last riser.
    east, = (f for f in runs if f['stairElementId'] == 1429108)
    upper = sh.union_all([registered({'ringsFeet': [t['ringFeet']]}) for t in east['treads']])
    throat = upper.convex_hull.buffer(20, join_style='mitre')

    # Replace the floating strips along the two short flights with the
    # four full returns shown around them on the plan.
    region = sh.box(42200, 120950, 45660, 124300).union(throat)
    for rows, base, mask in [(faces, 0, hidden), (detail, 4400, replaced)]:
        cut_walls(rows, base, region, mask, cap, side, 4400)
    omit.extend((3 * np.flatnonzero(hidden & ~prior)).tolist())
    sections = sections_at(master, 694, 4400, {1446864, 1446540, 1271609, 1442374, 700660, 1441418,
                                                1445423, 1440539} | set().union(*PIERS), drawing_xy)
    piers = [sh.union_all([sections[k] for k in group]).convex_hull for group in PIERS]
    columns = sh.union_all(piers, grid_size=1)
    cap(columns, 5010, WALL)
    edge(columns, 3000, 5010, SIDE)
    material = sh.union_all([sections[n] for n in (1271609, 1442374, 700660, 1441418, 1445423, 1440539)])
    material = sh.difference(material, throat, grid_size=1)
    old = []
    for rows, base, mask in [(faces, 0, hidden), (detail, 4400, replaced)]:
        local = rows[~mask & (rows[:, :, 1] == base + 610).all(1) & (rows[:, 0, 3] == WALL)]
        old.append(horizontal(local, base + 610))
    barriers = sh.union_all([columns, *old], grid_size=1)
    fill = polygons(sh.difference(material, barriers, grid_size=1))
    cap(fill, 5010, WALL)
    edge(fill, 4400, 5010, SIDE)
    edge(material, 3000, 4400, SIDE)
    edge(sections[1445423], 0, 3000, SIDE)

    # Carry the curtain wall across the exposed strip of slab above
    # the landing, keeping the individual mullion positions.
    glass = sh.union(sections[1446864], sections[1446540], grid_size=1)
    cap(glass, 5022, 0x557e8c)
    edge(glass, 4400, 5022, 0x8bbac7)
    edge(glass, 3000, 4400, 0x7895a5)

    # The triangle between the long run and the office is a closed
    # return. Follow the bare plate, without making it a destination.
    slabs = faces[~hidden & (faces[:, :, 1] == 25).all(1)]
    plates = horizontal(slabs, 25, [PLATE])
    clear = polygons(sh.difference(plates, sh.union(barriers, fill), grid_size=1))
    bay, = (p for p in sh.get_parts(clear) if sh.contains_xy(p, 46540, 119323))
    if not 6.2e6 < bay.area < 6.4e6:
        raise ValueError('Recheck the closed return beside 03-1051F.')
    cap(bay, 5000, 0xf1f2f4)
    edge(bay, 4425, 5000, 0xcecfd0)

    # Storage has a number on the floor, between two raised offices.
    # The drawing and the local model agree on the bay and its use.
    record, = (r for r in master['records'] if r['number'] == '03-1051E')
    storage = polygons(sh.intersection(clear, registered(record), grid_size=1))
    if not 5.8e6 < storage.area < 6e6 or not sh.contains_xy(storage, 49176, 115802):
        raise ValueError('Recheck the storage bay between 03-1051D and 03-1051F.')
    cap(storage, 5000, 0xf1f2f4)
    edge(storage, 4425, 5000, 0xcecfd0)
    rooms['03-1051E'] = [600, [np.asarray(storage.exterior.coords[:-1], int).ravel().tolist()]]
    kept = np.reshape(order[:common], (-1, 3))[~replaced].ravel().tolist()
    end = len(kept) + len(extra)
    return list(points), kept + extra + order[common:], end, plain + end - common
