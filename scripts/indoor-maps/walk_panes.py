"""Glaze the low corner at each end of the walk beside 04.

The model has the glass, in curtain panels 1849136 and 1850389. Reviter finds no native surface for
those two, and `revit-reference.mjs` reads only native surfaces, so the map showed a hole. The missing pane is the opening its own frame leaves, set in line with the panes
beside it. `prepare-exterior.py` adds it in a full rebuild. Run alone, this adds it to the
exterior and to each floor that shows the walk, without the model:
python3 scripts/indoor-maps/walk_panes.py
"""
import gzip

import numpy as np
import shapely as sh

from floor_tiles import HEADER, PAGE, decode

ROOF, GLASS, FRAME = 0xb6cfd9, 0x83b4bf, 0x355968
WIDTH, LENGTH = 5655, 40350  # of the roof, in millimetres
FLOORS = ('2', '3', '4')


def walk(faces):
    """The walk's faces, and the corner, long direction and width direction of its roof."""
    area = sh.area(sh.polygons(faces[:, :, [0, 2]]))
    # Its roof is one sloping rectangle: two triangles above and two below.
    slopes = [f for f in faces[(faces[:, 0, 3] == ROOF) & (np.abs(area - WIDTH * LENGTH / 2) < 2e6)]
              if np.ptp(f[:, 1]) > 1000]
    if len(slopes) != 4:
        raise ValueError('Check the glazed walk beside 04: its roof is not where it was.')
    corners = sh.get_coordinates(sh.oriented_envelope(sh.multipoints(np.array(slopes)[:, :, [0, 2]].reshape(-1, 2))))[:-1]
    sides = [corners[1] - corners[0], corners[3] - corners[0]]
    along = max(sides, key=np.linalg.norm) / LENGTH
    along = along / np.linalg.norm(along)
    across = np.array([along[1], -along[0]])
    ours = np.isin(faces[:, 0, 3], (GLASS, FRAME)) & sh.contains(
        sh.convex_hull(sh.multipoints(corners)).buffer(1200), sh.points(faces[:, :, [0, 2]].mean(axis=1)))
    # The Agora skylights and other windows share these colours. The walk stands on the 4.4 m deck.
    ours &= faces[:, :, 1].min(axis=1) > 4300
    return faces[ours], corners[0], along, across


def missing_panes(faces):
    """Triangles (x, y, z, colour) for the openings the frame leaves without glass."""
    faces = faces.astype(float)
    ours, origin, along, across = walk(faces)
    far = (ours[:, :, [0, 2]] - origin) @ along
    side = (ours[:, :, [0, 2]] - origin) @ across
    tint = ours[:, 0, 3]
    found = []
    for end, outer in ((far.min(), 1), (far.max(), -1)):
        near = (np.abs(far - end) < 400).all(axis=1)
        flat = sh.polygons(np.stack([side[near], ours[near][:, :, 1]], axis=-1))
        wall = sh.union_all(flat[sh.area(flat) > 1], grid_size=1)
        panes = far[near & (tint == GLASS)]
        depth = panes.min() if outer > 0 else panes.max()
        for part in sh.get_parts(wall):
            for ring in part.interiors:
                hole = sh.Polygon(ring)
                if hole.area < .3e6:
                    continue
                for face in sh.get_parts(sh.constrained_delaunay_triangles(hole.simplify(2))):
                    points = np.array(face.exterior.coords[:-1])
                    plan = origin + along * depth + np.outer(points[:, 0], across)
                    found.append([(round(x), round(y), round(z), GLASS) for (x, z), y in zip(plan, points[:, 1])])
    return np.array(found, dtype='<i4').reshape(-1, 3, 4)


def insert(mesh, panes, exterior):
    """The drawing with `panes` at the end of the pass that shows the walk. Nothing before them is renumbered."""
    version, n, size, common, plain = HEADER.unpack_from(mesh)
    points = np.frombuffer(mesh, '<i4', n * 4, HEADER.size).reshape(4, -1)
    order = np.frombuffer(mesh, '<i4', size, HEADER.size + n * 16).cumsum()
    rest = mesh[HEADER.size + 16 * n + 4 * size:]
    # The exterior's shared pass only hides the terrain. A floor's is what both of its theatres show.
    at = plain if exterior else common
    added = panes.reshape(-1, 4)
    order = np.concatenate([order[:at], n + np.arange(len(added)), order[at:]])
    header = HEADER.pack(version, n + len(added), len(order), common + (0 if exterior else len(added)),
                         plain + len(added))
    return (header + np.concatenate([points, added.T], axis=1).astype('<i4').tobytes()
            + np.diff(order, prepend=0).astype('<i4').tobytes() + rest)


def build(folder=PAGE):
    for name in ('campus-exterior.bin', *(f'floor-details-{level}.bin' for level in FLOORS)):
        raw = gzip.decompress((folder / name).read_bytes())
        details = name.startswith('floor')
        split = 4 + int.from_bytes(raw[:4], 'little') if details else len(raw)
        mesh = raw[4:split] if details else raw
        panes = missing_panes(decode(mesh)[0])
        print(name, len(panes), 'triangles added')
        if not len(panes):
            continue
        mesh = insert(mesh, panes, not details)
        packet = len(mesh).to_bytes(4, 'little') + mesh + raw[split:] if details else mesh
        (folder / name).write_bytes(gzip.compress(packet, mtime=0))


if __name__ == '__main__':
    build()
