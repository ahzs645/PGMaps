"""Cut the Research Laboratory stair at the turn shown in the fourth-floor plan."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE
from room_master import projector
from room_walls import horizontal


def research_stairs(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level not in ('2', '3', '4'):
        return vertices, order, common, plain

    # The north flight is immediately against the facade. The upper slab
    # changes shape at each turn. Continue its actual perimeter down to
    # the level below, so an oblique view cannot see the lower railing
    # through the gap between the drawing and the outside cladding.
    slab = faces[(faces[:, :, 0].min(1) < -36500) & (faces[:, :, 0].max(1) > -46000)
                 & (faces[:, :, 2].min(1) < -53000) & (faces[:, :, 2].max(1) > -64800)]
    openings = [sh.Polygon(r) for p in sh.get_parts(horizontal(slab, 5, [PLATE])) for r in p.interiors]
    well, = [p for p in openings if sh.contains_xy(p, -41900, -60200)]
    if not 11.6e6 < well.area < 15.9e6:
        raise ValueError('Recheck the north Research Laboratory stair cut.')
    bottom, height = {'2': (0, 4400), '3': (4400, 7400), '4': (7400, 10400)}[level]
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    # Recess the lining behind the tread ends. Keep the painted floor
    # below the first tread to avoid coplanar faces.
    cap(well, bottom - 10, 0xaac3ce)
    edge(sh.set_precision(well.buffer(4, join_style='mitre'), 1), bottom - 10, height + 5, 0x819ba9)
    if level == '4':
        # 04-S401 climbs eight treads to a turn. Its return to the penthouse
        # extends past the end of the incoming flight, so a cut based only on
        # their overlap leaves a disconnected row of treads above the hall.
        flight, = (f for f in master['stairDisplay']['sourceFlights'] if f['stairElementId'] == 2162706)
        run, = flight['runs']
        steps = sorted(flight['treads'], key=lambda t: t['elevationFeet'])
        project = projector(master['alignment'])
        parts = [project({'ringsFeet': [t['ringFeet']]}) for t in steps]
        turn = int(np.argmax(sh.area(parts)))
        if len(steps) != 27 or turn != 8 or parts[turn].area < 3e6:
            raise ValueError('Recheck the turning landing at 04-S401.')

        # Include the underside of the turn while preserving the vertical
        # end face of the last visible step along the same plan edge.
        cut = round((steps[turn - 1]['elevationFeet'] - run['bottomElevationFeet']) * 304.8)
        upper = sh.transform(sh.union_all(parts[turn:]), lambda xy: drawing_xy(xy, master['alignment']))
        ids = np.flatnonzero(np.isin(faces[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9])
                            & (faces[:, :, 1].min(1) >= cut))
        centres = faces[ids][:, :, [0, 2]].mean(1)
        overhead = ids[sh.contains_xy(upper.buffer(2), *centres.T)]
        if len(overhead) != 240:
            raise ValueError('Recheck the upper return at 04-S401.')
        omit.extend(np.setdiff1d(3 * overhead, omit).tolist())
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
