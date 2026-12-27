"""Stair cutaways on the registered visitor drawings (plan dm, height mm)."""
import numpy as np
import shapely as sh


def stair_runs(level):
    """Each run includes its first and last cross sections. Use the same
    dimensions and landing datum on both levels. Heights interpolate the
    storeys: 4 m in the Sport Centre, drawn for looks, including the
    two-storey court connections, and 2.9 m in the Forestry Laboratory.
    """
    runs = []

    def run(n, start, end, a, b):
        runs.append([n, start, end, *a, *b])

    def across(n, start, end, left, right, near, far):
        run(n, start, end, [left, near, left, far], [right, near, right, far])

    def along(n, start, end, left, right, near, far):
        run(n, start, end, [left, near, right, near], [left, far, right, far])

    def landing(height, left, near, right, far):
        across(1, height, height, left, right, near, far)

    if level.startswith('11'):
        # 11-S101 / S201. The short run starts inside the lobby door.
        # Its break lies beyond the turn on the upper drawing.
        # Level 2 is 2.9 m up: 16 rises of 181 mm.
        base, turn = (0, 1088) if level == '11-1' else (-2900, -1812)
        across(6, base, turn, -19, -33, -154, -145)
        landing(turn, -43, -166, -33, -145)
        if level == '11-2':
            across(10, turn, 0, -33, -5, -166, -157)
        return runs

    lower, main, upper = level == '14-1', level == '14-2', level == '14-3'
    if not upper:
        base = 0 if lower else -4000
        # S101 / S201, west. The main drawing completes the long return
        # cut by the diagonal on Lower. Allow for the offset centre wall.
        if lower:
            across(6, 0, 1200, -102, -116, 374, 394)
            landing(1200, -146, 374, -116, 394)
            landing(1200, -146, 394, -125, 399)
            landing(1200, -146, 399, -124, 419)
            across(8, 1200, 2800, -124, -102, 399, 419)
        else:
            landing(-2800, -146, 399, -124, 419)
            across(8, -2800, -1200, -124, -102, 399, 419)
            across(6, -1200, 0, -102, -86, 399, 419)

        # S102 / S202, north. Both drawings show the same straight run.
        # Keep the door under the second half visible in the lower cut.
        across(10, base, base + 2000, -35, -8.5, -256, -236)
        if main:
            across(10, -2000, 0, -8.5, 18, -256, -236)

    if not lower:
        # Main to S302. The new run starts by the south approach. The
        # turn wraps the end of the divider, clear of the track on Upper.
        if main:
            across(20, 0, 2000, 21, -35, -222, -202)
            landing(2000, -54, -222, -35, -202)
            landing(2000, -54, -256, -47, -222)
        else:
            landing(-2000, -54, -256, -35, -236)
            across(20, -2000, 0, -35, 18, -256, -236)

    # S105 / S205 and the upper lobby. Preserve the slight splay of
    # the two flights and the offset of their respective starting doors.
    near = [-16, 381, -16, 395]
    far = [-16, 399, -17, 415]
    if lower:
        run(9, 0, 1600, [10, 377, 11, 394], near)
        # The divider on Lower passes underneath this landing.
        landing(1600, -33, 381, -16, 399)
        run(1, 1600, 1600, [-33, 399, -33, 415], far)
    elif main:
        # Continue the lower landing by one tread under the cut.
        edge = [-13, 399, -14, 415]
        run(1, -2400, -2400, far, edge)
        run(13, -2400, 0, edge, [23, 401, 22, 417])
    if not lower:
        base = 0 if main else -4000
        run(14, base, base + 2000, [22, 377, 23, 393], near)
        # The landing spans the triangular gap between the two bands.
        run(1, base + 2000, base + 2000, [-33, 380, -33, 395], near)
        run(1, base + 2000, base + 2000, [-33, 395, -33, 399], [-16, 395, -16, 399])
        run(1, base + 2000, base + 2000, [-33, 399, -33, 415], far)
        if upper:
            run(14, -2000, 0, far, [23, 401, 22, 417])

    if main:
        # The two isolated platforms, 14-290 and 14-292, have no second
        # storey or public transfer. Estimate their rise from 9 treads.
        for start, end, stop in [(339, 316, 297), (-195, -173, -153)]:
            along(9, 0, 1620, 106, 124, start, end)
            landing(1620, 106, min(end, stop), 124, max(end, stop))
    else:
        # S103 / S303 and S104 / S304. Both start on the right even
        # though their entry doors are mirrored. The centre return is
        # common to the two cutaways. There is no stop on Main.
        for a, b, c, d in [(-719, -708, -704, -693), (445, 456, 460, 470)]:
            left, right = a, d
            if lower:
                landing(0, left, 42, right, 54)
                along(10, 0, 2667, c, d, 54, 86)
                landing(2667, left, 86, right, 97)
                along(10, 2667, 5333, a, b, 86, 54)
            else:
                along(10, -5333, -2667, a, b, 86, 54)
                # The upper divider extends 200 mm beyond the lower one.
                landing(-2667, a, 42, d, 52)
                landing(-2667, a, 52, b, 54)
                landing(-2667, c, 52, d, 54)
                along(10, -2667, 0, c, d, 54, 86)
                landing(0, left, 86, right, 97)
    return runs


# Fragments of the plan slab lost with the CAD stair breaks, at the
# west exit, the two lobby approaches, the north door and the lab well.
# Each repair is confined to the well or the surveyed doorway returns.
WELL_FILLS = {
    '14-1': [(-146, 373, -86, 419), (-34, 378, 16, 417)],
    '14-2': [(-146, 373, -86, 419), (-34, 376, 32, 418), (18, -256, 56, -203)],
    '14-3': [(-33, 373, 23, 418), (-719, 42, -693, 97), (445, 42, 470, 97)],
    '11-2': [(-43, -166, -10, -145), (-10, -166, 13, -150)],
}


def stair_details(level):
    """Store top quads and only exposed vertical faces, all in millimetres.

    Splitting the edges at every junction lets one long landing meet both
    flights, including offset or splayed ones. Neighbouring steps share
    one riser. Return the outside edges to the floor to close each well.
    """
    tops, edges = [], []
    for count, start, end, *coords in stair_runs(level):
        stations = np.linspace(*np.reshape(coords, (2, 2, 2)) * 100, count + 1).round().astype(int)
        for i, (a, b) in enumerate(zip(stations, stations[1:])):
            h = round(start + (end - start) * (i + 1) / count)
            # In the x/z plane, clockwise tops face up. The native plan
            # renderer can discard the opposite winding of each soffit.
            ring = np.concatenate((a, b[::-1]))
            if sh.is_ccw(sh.LinearRing(ring)):
                ring = ring[::-1]
            tops.append([h, *ring.ravel().tolist()])
            if start != end:
                edges.append([h, *a.ravel().tolist()])
    steps = sh.polygons(np.array(tops)[:, 1:].reshape((-1, 4, 2)))
    if sh.area(steps).sum() != sh.union_all(steps).area:
        raise ValueError(f'{level}: overlapping stair treads')
    borders = sh.boundary(steps)
    tree = sh.STRtree(borders)
    sides = []
    # A cut through a descent needs the whole well wall. On the way
    # up, only show the stepped underside. Leave the floor and doors
    # visible underneath instead of extruding the landing to the floor.
    thickness = 300

    def soffit(height):
        return max(0, height - thickness)

    for line in sh.get_parts(sh.union_all(borders)):
        points = np.asarray(line.coords, dtype=int)
        for a, b in zip(points, points[1:]):
            neighbours = tree.query(sh.Point((a + b) / 2), predicate='intersects')
            heights = [tops[i][0] for i in neighbours]
            if len(heights) == 1:
                heights.append(0)
            if len(heights) != 2:
                raise ValueError(f'{level}: recheck the stair boundary at {a}, {b}')
            lo, hi = sorted(heights)
            if lo == hi:
                continue
            edge = [*a.tolist(), *b.tolist()]
            if lo < 0:
                sides.append([lo, min(0, hi), *edge])
            if hi > 0:
                if lo <= 0:
                    sides.append([soffit(hi), hi, *edge])
                else:
                    sides.append([lo, hi, *edge])
                    if soffit(lo) < soffit(hi):
                        sides.append([soffit(lo), soffit(hi), *edge])

    return dict(tops=tops, sides=sides, thickness=thickness, edges=edges)
