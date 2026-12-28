"""Set the outside windows where the campus floor plan has them.

The Revit model spaces its windows its own way, up to half a metre off, and leaves some out. The floor
plan drawing is the more accurate of the two, so `plan-windows.json` holds the windows that change:
`out` lists the ones to take away and `in` the ones to draw, each as the two ends (x, z) and the sill and
head in millimetres. The plan is cut at one height, so sills and heads come from the model,
except on the courtyard walls of 04 and 05, where they were measured in photographs, and on the walls in
`ROWS`, which stands for both the plan's windows and the model's own (docs/indoor-maps.md).
`prepare-exterior.py` calls `set_windows` in a full rebuild. Run alone, it changes the exterior without the model:
python3 scripts/indoor-maps/plan_windows.py
"""
import gzip
import json

import numpy as np
import shapely as sh

import wall_posts as wp
from floor_tiles import HEADER, PAGE, decode
from photo_edges import pin_shell

PLAN = PAGE.parents[2] / 'scripts/indoor-maps/plan-windows.json'
FRAME, CLEAR, UPPER = 0x305465, 0x83b4bf, 0x9ccbd2

# Measured rows of windows (mm above Floor 1). Each wall goes from a to b with the outside on its right, in
# plan metres. A row is found by the sill it had: its new sill and head, or None where there is no window,
# such as the model's separate top lights. The new sills are never an old one, so a second run changes nothing.
ROWS = [
    # 04: the west walls, where the top row is taller at the north end and beside the lounge, then the north wing.
    ([((-41.2, -24.1), (-47.7, -46.5)), ((-45.9, -8.1), (-45.9, -12.8))],
     {4450: (6100, 7650), 9383: (10650, 12200), 14317: (15100, 17300)}),
    ([((-19.3, 38.4), (-29.8, 0.7)), ((-27, -64.5), (-14.8, -22.6))],
     {4450: (6100, 7650), 9383: (10650, 12200), 14317: (15100, 16750)}),
    # 05: the windows of the low wing, whose eave is 2.9 m up.
    ([((69.6, -36.5), (81, -33.1)), ((87.3, -32.6), (98.5, -32.5)), ((99.3, -32.3), (100.5, -31.3)),
      ((100.7, -30.6), (93.2, -4.2)), ((95.2, -11.9), (94.3, -10.7)), ((94.1, -10.2), (94.2, -8.5)),
      ((93, 1.6), (86.4, 20.4)), ((91.6, 5.8), (90.7, 7)), ((90.5, 7.5), (90.7, 9.4))],
     {50: (500, 2400), 2425: None}),
    # 06: the upper floor to the west and south-west, both floors of the wings to the south and east.
    ([((-76.7, 126.7), (-74.3, 117.8)), ((-63, 132.8), (-74.2, 129.7))], {9150: (9950, 12050), 11525: None}),
    ([((-24.2, 138.5), (-36.9, 135))], {5450: (5500, 7800), 7825: None, 9150: (9950, 12050), 11525: None}),
    ([((9.7, 111.4), (-1.8, 130.6))], {4450: (5500, 7800), 9150: (9950, 12050)}),
    # 08: Floor 1 of the west wall is below the ground outside, and three bays have panels in place of windows
    # on Floor 2.
    ([((-11.1, -75.8), (-15.8, -91.4)), ((-17.4, -93), (-20.4, -103.1))], {1050: None}),
    ([((-11.5, -76.8), (-16, -92.2))], {4450: None}),
    ([((0, -129), (19, -60.6)), ((-7, -57.8), (-10.9, -71.4)), ((-11.1, -75.8), (-15.8, -91.4)),
      ((-17.4, -93), (-20.4, -103.1)), ((-21.6, -104.5), (-26.5, -120.3)), ((-26.8, -125.1), (-25.8, -125.4)),
      ((-17.5, -131.9), (-13.8, -133)), ((-13.2, -132.5), (-11.4, -127)), ((-5.6, -128.9), (-1.3, -130.1)),
      ((18.6, -62.5), (13.8, -61.9)), ((-1, -57.7), (-5.4, -55.5))],
     {1050: (1450, 3200), 3425: None, 4450: (6000, 7800), 9150: (10150, 12000), 13850: (14350, 16100)}),
    # 09, which steps down with the ground: north, north-east, south, and the glass front to the east.
    ([((33.4, -93.5), (74.2, -108.9))], {1425: (100, 1700), 4450: (3800, 5700)}),
    ([((74.4, -108.9), (78.3, -99.2))], {1425: (-450, 1400), 4450: (3000, 5550)}),
    ([((82.9, -78.2), (42.5, -66.4))], {1425: (-550, 1800), 4450: (4000, 5750)}),
    ([((86.3, -87.6), (88.3, -80.9))], {1425: None, 4450: (-3300, 6300)}),
    # 10, but for its stair towers and the glazed middle.
    ([((40.2, -195.4), (51.3, -157.7)), ((51.1, -157.3), (25.9, -150.1)), ((25.5, -150.2), (23.6, -156.7)),
      ((23.7, -157.1), (18.7, -155.6)), ((5.9, -151.8), (0.3, -150.1)), ((0.4, -150.3), (-3, -151)),
      ((-2.8, -150.8), (-4.8, -144.4)), ((-4.9, -144.4), (-30.3, -151.4)), ((-30.4, -151.6), (-19.6, -189.5)),
      ((-19.5, -189.6), (-3.2, -185)), ((1.6, -183.7), (5.8, -182.4)), ((6, -182.1), (4.1, -175.6)),
      ((18.2, -175.7), (14.5, -187.9)), ((14.8, -188.2), (17.8, -189.1)), ((22.8, -190.6), (39.9, -195.7))],
     {1050: (1350, 3250), 3425: None, 4450: (5550, 7450), 6825: None, 8850: (9750, 11650), 11225: None,
      13250: (14000, 15850), 15625: None}),
]


def pane(ax, az, bx, bz, sill, head, upper=0):
    """The frame, and the glass 18 mm in front of it. The outside is on the right, going from a to b."""
    a, b = np.array([ax, az], float), np.array([bx, bz], float)
    along = (b - a) / np.linalg.norm(b - a)
    out = np.array([along[1], -along[0]])
    glass = a + along * 32 + out * 18, b - along * 32 + out * 18
    for (p, q), low, high, colour in (((a, b), sill, head, FRAME),
                                      (glass, sill + 40, head - 40, UPPER if upper else CLEAR)):
        (x0, z0), (x1, z1) = np.rint([p, q]).astype(int).tolist()
        corners = [(x0, low, z0, colour), (x1, low, z1, colour), (x1, high, z1, colour), (x0, high, z0, colour)]
        yield [corners[i] for i in (0, 3, 1)]
        yield [corners[i] for i in (1, 3, 2)]


def span(faces):
    """The two ends and heights of an upright rectangle drawn as two triangles."""
    points = faces.reshape(-1, 4)
    ends = sorted({(int(p[0]), int(p[2])) for p in points})
    return (*(v for end in ends for v in end), int(points[:, 1].min()), int(points[:, 1].max()))


def frames_of(faces):
    """Where a window starts: two triangles of its frame, then two of its glass."""
    return np.flatnonzero((faces[:-3, 0, 3] == FRAME) & (faces[1:-2, 0, 3] == FRAME)
                          & np.isin(faces[2:-1, 0, 3], (CLEAR, UPPER)))


def measured(row):
    """A window (as in `in`) with the heights `ROWS` has for it, or None where it has no window."""
    ax, az, bx, bz, sill = row[:5]
    along = np.array([bx - ax, bz - az]) / np.hypot(bx - ax, bz - az)
    middle = sh.Point((ax + bx) / 2000, (az + bz) / 2000)
    for walls, rows in ROWS:
        if sill not in rows:
            continue
        for a, b in walls:
            way = np.subtract(b, a) / np.hypot(*np.subtract(b, a))
            # Bays and piers put the windows of one wall on a few lines.
            if along @ way > 0.97 and sh.LineString([a, b]).buffer(1.6, cap_style='flat').contains(middle):
                return rows[sill] and [ax, az, bx, bz, *rows[sill], *row[6:]]
    return row


def heights(mesh):
    """The windows to put at their measured heights, as a plan for `replace`."""
    common, faces = HEADER.unpack_from(mesh)[3], decode(mesh)[0].astype(int)
    plan = {'out': [], 'in': []}
    for i in frames_of(faces):
        if 3 * i < common:
            continue
        ax, az, bx, bz, sill, head = span(faces[i:i + 2])
        # The glass is in front of the frame.
        x, z = faces[i + 2:i + 4][:, :, [0, 2]].mean(axis=(0, 1)) - [(ax + bx) / 2, (az + bz) / 2]
        ends = (ax, az, bx, bz) if (bz - az) * x - (bx - ax) * z > 0 else (bx, bz, ax, az)
        row = [*ends, sill, head, int(faces[i + 2, 0, 3] == UPPER)]
        new = measured(row)
        if new is not row:
            plan['out'].append(span(faces[i:i + 2]))
            if new and new not in plan['in']:
                plan['in'].append(new)
    return plan


def replace(mesh, plan):
    version, n, size, common, plain = HEADER.unpack_from(mesh)
    points = np.frombuffer(mesh, '<i4', n * 4, HEADER.size).reshape(4, -1)
    order = np.frombuffer(mesh, '<i4', size, HEADER.size + n * 16).cumsum()
    faces = points.T[order].reshape(-1, 3, 4)
    taken = {tuple(row) for row in plan['out']}
    keep = np.ones(len(faces), bool)
    met = set()
    for i in frames_of(faces):
        if 3 * i >= common and (row := span(faces[i:i + 2])) in taken:
            keep[i:i + 4] = False
            met.add(row)
    if not met:
        return mesh
    if met != taken:
        raise ValueError(f'{len(taken - met)} windows of plan-windows.json are not in the exterior.')
    new = np.array([face for row in plan['in'] for face in pane(*row)], dtype='<i4').reshape(-1, 4)
    kept = np.repeat(keep, 3)
    first = order[:plain][kept[:plain]]
    order = np.concatenate([first, n + np.arange(len(new)), order[plain:][kept[plain:]]])
    # Leave out the corners nothing uses any more.
    used, order = np.unique(order, return_inverse=True)
    points = np.concatenate([points, new.T], axis=1)[:, used]
    print(len(taken), 'windows out,', len(plan['in']), 'in')
    return (HEADER.pack(version, len(used), len(order), common, len(first) + len(new))
            + points.astype('<i4').tobytes() + np.diff(order, prepend=0).astype('<i4').tobytes()
            + mesh[HEADER.size + 16 * n + 4 * size:])


def set_windows(folder=PAGE):
    path = folder / 'campus-exterior.bin'
    mesh = replace(gzip.decompress(path.read_bytes()), json.loads(PLAN.read_bytes()))
    path.write_bytes(gzip.compress(replace(mesh, heights(mesh)), mtime=0))


def main():
    set_windows()
    pin_shell(PAGE)
    # The list of smoothed outside walls names triangles by position, and those have moved.
    shell = wp.shell_walls(gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes()),
                           json.loads((PAGE / wp.SHAPES).read_bytes()))
    (PAGE / wp.SHELL).write_text(json.dumps(shell, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
