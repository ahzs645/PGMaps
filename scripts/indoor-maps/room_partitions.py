"""Straighten reviewed embedded supports in the display and matching pick rings."""
import numpy as np
import shapely as sh

from room_fronts import reviewed_front
from reviewed_joins import APPROVED, reviewed_partition
from room_recesses import room_faces, scan_level


# Drawing x, z, circumradius (mm), number of adjoining room blocks. These
# reviewed exceptions supplement the paired detector. A blind filter would
# remove jambs, equipment bays and freestanding columns. The two corners
# at 05-440/442 need their incoming sides extended to meet.
SUPPORTS = {
    'B': [(41352, -168846, 438, 1), (29780, -159478, 614, 1)],
    '1': [(-7436, 1584, 305, 2), (23315, 102003, 228, 2),
          (56322, 162558, 283, 1), (54620, 156713, 283, 1), (39544, -174716, 467, 1)],
    '2': [(47470, -42244, 304, 1), (56353, 25678, 355, 1),
          (41246, -168987, 501, 1), (37900, -180482, 486, 1)],
    '3': [(56353, 25678, 355, 1), (42919, -163234, 498, 1), (-2266, -176484, 484, 1)],
    '4': [(47469, -42244, 304, 2), (-15610, -180233, 492, 1), (27944, -165100, 487, 1)],
}


def straighten(points, centre, radius):
    near = np.abs(np.linalg.norm(points - centre, axis=1) - radius) <= 15
    n = near.sum()
    if n < 4:
        return None
    start, = np.flatnonzero(near & ~np.roll(near, 1))
    q = np.roll(points, -start, axis=0)
    u, v = q[0] - q[-1], q[n-1] - q[n]
    if centre == (47469, -42244):
        if abs(u @ v) > .07 * np.linalg.norm(u) * np.linalg.norm(v):
            raise ValueError('Check the two perpendicular partitions beside 05-440.')
        t, _ = np.linalg.solve(np.column_stack([u, -v]), q[n-1] - q[0])
        return np.vstack([np.rint(q[0] + t * u), q[n:]]).astype(int)
    # Keep the two ends where the old recess met the partition.
    chord = q[n-1] - q[0]
    if min(u @ chord / np.linalg.norm(u), -v @ chord / np.linalg.norm(v)) < .995 * np.linalg.norm(chord):
        raise ValueError(f'Recheck the partition alignment at {centre}.')
    return np.vstack([q[0], q[n-1:]])


def column_hole(hole, columns, floor, barriers):
    """Only the measured post within the room, never a shaft or a doorway."""
    shape = sh.Polygon(hole)
    if not 30000 <= shape.area <= 1250000:
        return False
    ids = columns.query(shape, predicate='intersects')
    if len(ids) != 1 or shape.hausdorff_distance(columns.geometries[ids[0]]) > 15:
        return False
    return floor.covers(shape) and not len(barriers.query(shape, predicate='intersects'))


def room_partitions(faces, rooms, cells, omit, level, height, walls, master=None, drawing_xy=None, posts=None):
    """Rebuild each affected room once, including rooms with two recesses."""
    entries = [(name, *v[:2]) for name, v in rooms.items()]
    entries.extend((f'cell-{i}', y, r) for i, (_, y, _, _, r) in enumerate(cells))
    base = -1000 if level == '1' else height
    findings = scan_level(faces, rooms, cells, omit, walls, base, master, drawing_xy)
    supports = [(x, z, r, n, None, None) for x, z, r, n in SUPPORTS[level]]
    pending = dict(APPROVED.get(level, {}))
    reviewed = []
    for item, owners, reason in findings:
        if item.corner in pending:
            reviewed_partition(item, owners, reason, pending.pop(item.corner))
            reviewed.append((*item.corner, item.radius, len(owners), owners, item.patch))
            continue
        if reason or any(np.linalg.norm(np.subtract(item.corner, s[:2])) <= 15 for s in SUPPORTS[level]):
            continue
        supports.append((*item.corner, item.radius, len(owners), owners, item.patch if len(owners) == 1 else None))
    automatic = supports[len(SUPPORTS[level]):]
    print(level, sum(s[3] == 2 for s in automatic), 'automatic partition joins,',
          sum(s[3] == 1 for s in automatic), 'embedded columns,',
          len(SUPPORTS[level]), 'reviewed supports,', len(reviewed), 'approved partition joins')
    if pending:
        raise ValueError(f'Approved joins missing on floor {level}: {list(pending)}')
    supports.extend(reviewed)
    counts = [0] * len(supports)
    replaced = {}
    sections = {}
    blocks = []
    elevations = faces[:, :, 1].max(axis=1)
    for name, y, rings in entries:
        if y % 1000 != 600:
            continue
        points, *holes = [np.reshape(r, (-1, 2)) for r in rings]
        old = sh.Polygon(points, holes)
        changed = False
        for i, (x, z, radius, _, owners, patch) in enumerate(supports):
            if owners is not None and name not in owners:
                continue
            if patch is None:
                replacement = straighten(points, (x, z), radius)
            else:
                # Multiple stretches can touch the same radius (07-507).
                # Drop only the interior vertices of this confirmed patch.
                inside = set(patch.exterior.coords[1:-2])
                replacement = points[[tuple(p) not in inside for p in points]]
            if replacement is None:
                continue
            new = sh.Polygon(replacement, holes)
            prior = sh.Polygon(points, holes)
            if (not new.is_valid or not new.buffer(1).covers(prior)
                    or (patch is not None and not new.difference(prior).equals(patch))
                    or not 8000 < new.area - prior.area < 750000
                    or not sh.Point(x, z).buffer(radius + 24).covers(new.difference(prior.buffer(1)))):
                raise ValueError(f'Recheck the support footprint at {(x, z)}.')
            points = replacement
            counts[i] += 1
            changed = True
        if level == '1':
            front = reviewed_front(name, points, walls)
            if front is not None:
                points = np.asarray(front.exterior.coords[:-1], int)
                for ring in front.interiors:
                    hole = np.asarray(ring.coords[:-1], int)
                    holes.append(hole)
                    rings.append(hole.ravel().tolist())
                new = sh.Polygon(points, holes)
                changed = True
        if holes and posts:
            if y not in sections:
                plate = faces[(faces[:, :, 1] == y - 595).all(axis=1) & (faces[:, 0, 3] == 0xf7f7f5)]
                slab = sh.union_all(sh.polygons(plate[:, :, [0, 2]]), grid_size=1)
                sh.prepare(slab)
                blocked = faces[(elevations >= y - 600) & (faces[:, :, 1].min(axis=1) <= y + 10)
                                & np.isin(faces[:, 0, 3], [0x9ecbf1, 0xdeded9, 0xc8ded2, 0xbdd5c9, 0xd3d6d4])]
                obstacles = sh.STRtree([*sh.polygons(blocked[:, :, [0, 2]]),
                                        *(wall for h, wall in walls if h == base + y - 600)])
                sections[y] = posts(base + y - 600), slab, obstacles
            kept = [ring for ring in holes if not column_hole(ring, *sections[y])]
            if len(kept) != len(holes):
                new = sh.Polygon(points, kept)
                rings[1:] = [ring.ravel().tolist() for ring in kept]
                changed = True
        if not changed:
            continue

        # Shared suites have several pick keys on a single room top.
        key = (y, sh.normalize(old))
        if key in replaced:
            if not replaced[key].equals(new):
                raise ValueError(f'Recheck the shared room surface at {name}.')
            rings[0] = points.ravel().tolist()
            continue
        replaced[key] = new
        ids = room_faces(faces, elevations, y, old)
        if name == '07-507':
            # Four sides of the adjacent grey room lie within the 13 mm
            # pick tolerance. Preserve them, including the opposite face.
            ids = ids[np.isin(faces[ids, 0, 3], [0xdcd7ed, 0xbcb7ca])]
        block = faces[ids]
        (top, high), (side, low) = sorted(set(zip(block[:, 0, 3], block[:, :, 1].min(1))),
                                        key=lambda item: -item[1])
        surface = sh.union_all(sh.polygons(block[block[:, 0, 3] == top][:, :, [0, 2]]), grid_size=1)
        if (high != y or low >= high or set(3 * ids).intersection(omit)
                or abs(surface.area - old.area) > .01 * old.area):
            raise ValueError(f'Recheck the original room block near {points[0]}.')
        rings[0] = points.ravel().tolist()
        omit.extend((3 * ids).tolist())
        blocks.append((new, base + y, base + int(low), int(top), int(side)))
    if counts != [s[3] for s in supports]:
        raise ValueError(f'Recheck rooms sharing supports on floor {level}: {counts}')
    return blocks
