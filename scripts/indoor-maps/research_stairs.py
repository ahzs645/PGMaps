"""Cut the Research Laboratory stair at the turn shown in the fourth-floor plan."""
import numpy as np
import shapely as sh

from room_master import projector


def research_stairs(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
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
    return vertices, order, common, plain
