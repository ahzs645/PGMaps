"""Set the outside windows where the campus floor plan has them.

The Revit model spaces its windows its own way, up to half a metre off, and leaves some out. The floor
plan drawing is the more accurate of the two, so `plan-windows.json` holds the windows that change:
`out` lists the ones to take away and `in` the ones to draw, each as the two ends (x, z) and the sill and
head in millimetres. The plan is cut at one height, so sills and heads come from the model,
except on the courtyard walls of 04 and 05, where they were measured in photographs (docs/indoor-maps.md).
`prepare-exterior.py` calls `set_windows` in a full rebuild. Run alone, it changes the exterior without the model:
python3 scripts/indoor-maps/plan_windows.py
"""
import gzip
import json

import numpy as np

import wall_posts as wp
from floor_tiles import HEADER, PAGE
from photo_edges import pin_shell

PLAN = PAGE.parents[2] / 'scripts/indoor-maps/plan-windows.json'
FRAME, CLEAR, UPPER = 0x305465, 0x83b4bf, 0x9ccbd2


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


def replace(mesh, plan):
    version, n, size, common, plain = HEADER.unpack_from(mesh)
    points = np.frombuffer(mesh, '<i4', n * 4, HEADER.size).reshape(4, -1)
    order = np.frombuffer(mesh, '<i4', size, HEADER.size + n * 16).cumsum()
    faces = points.T[order].reshape(-1, 3, 4)
    taken = {tuple(row) for row in plan['out']}
    keep = np.ones(len(faces), bool)
    met = set()
    frames = np.flatnonzero((faces[:-3, 0, 3] == FRAME) & (faces[1:-2, 0, 3] == FRAME)
                            & np.isin(faces[2:-1, 0, 3], (CLEAR, UPPER)))
    for i in frames:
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
    path.write_bytes(gzip.compress(replace(gzip.decompress(path.read_bytes()), json.loads(PLAN.read_bytes())), mtime=0))


def main():
    set_windows()
    pin_shell(PAGE)
    # The list of smoothed outside walls names triangles by position, and those have moved.
    shell = wp.shell_walls(gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes()),
                           json.loads((PAGE / wp.SHAPES).read_bytes()))
    (PAGE / wp.SHELL).write_text(json.dumps(shell, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
