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


def room_partitions(faces, rooms, cells, omit, level, height, walls, master=None, drawing_xy=None):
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
    shared = None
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
        if not changed:
            continue

        # 09-330 and 09-340 have separate pick keys on the same top.
        # Retire and redraw that block once, keeping both pick rings.
        if name in ('09-330', '09-340'):
            if shared is not None:
                if shared != (old, new):
                    raise ValueError('The shared Building 09 partition changed.')
                rings[0] = points.ravel().tolist()
                continue
            shared = old, new
        ids = room_faces(faces, elevations, y, old)
        # Both office-divider returns reach a common centreline. The
        # tolerance also catches four side triangles of the opposite room.
        if name in ('03-011', '03-015'):
            colours = [0xc9b9ed, 0xab9eca] if name == '03-011' else [0xffdb95, 0xdabb7e]
            ids = ids[np.isin(faces[ids, 0, 3], colours)]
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


def room_post_finishes(faces, rooms, cells, omit, blocks, walls, base, posts):
    """Cap only room holes that match a structural section on the same slab.

    Selection rings are simplified to 12 mm. Take the exact cap and tint
    from the displayed triangles or replacement block, once per physical
    hole even when several labels share the room.
    """
    entries = [value[:2] for value in rooms.values()] + [(y, r) for _, y, _, _, r in cells]
    keep = np.ones(len(faces), bool)
    retired = np.asarray(omit, dtype=int) // 3
    keep[retired[retired < len(faces)]] = False
    flat = faces[keep & (np.ptp(faces[:, :, 1], axis=1) == 0)]
    finishes = {}
    # The basement cut misses the bottom of this single support. The
    # two sections above it coincide exactly with the Materials Lab hole.
    # No other room may borrow a column from an adjacent level.
    lab = None
    if '10-B512' in rooms:
        height, (_, ring) = rooms['10-B512'][:2]
        lab = sh.Polygon(np.reshape(ring, (-1, 2)))
        if (base + height != -1600 or lab.centroid.distance(sh.Point(42984, -163240)) > 2
                or not 560000 < lab.area < 564000):
            raise ValueError('Recheck the 750 mm Materials Lab cutout.')
        for section in (-1000, 0):
            tree = posts(section)
            matches = tree.query(lab, predicate='intersects')
            if len(matches) != 1 or lab.hausdorff_distance(tree.geometries[matches[0]]) > 2:
                raise ValueError('Recheck the model support over 10-B512.')
    for y in sorted({h for h, r in entries if h % 1000 == 600 and len(r) > 1}):
        elevation = base + y - 600
        columns = posts(elevation)
        plate = flat[(flat[:, 0, 1] == y - 595) & (flat[:, 0, 3] == 0xf7f7f5)]
        slab = sh.union_all(sh.polygons(plate[:, :, [0, 2]]), grid_size=1)
        sh.prepare(slab)
        blocked = faces[(faces[:, :, 1].max(axis=1) >= y - 600) & (faces[:, :, 1].min(axis=1) <= y + 10)
                        & np.isin(faces[:, 0, 3], [0x9ecbf1, 0xdeded9, 0xc8ded2, 0xbdd5c9, 0xd3d6d4])]
        barriers = sh.STRtree([*sh.polygons(blocked[:, :, [0, 2]]),
                              *(wall for h, wall in walls if h == elevation)])
        tops = flat[flat[:, 0, 1] == y]
        pieces = [(shape, colour) for shape, high, _, colour, _ in blocks if high == base + y]
        for tint in np.unique(tops[:, 0, 3]):
            rows = tops[tops[:, 0, 3] == tint]
            surface = sh.union_all(sh.polygons(rows[:, :, [0, 2]]), grid_size=1)
            pieces.extend((p, int(tint)) for p in sh.get_parts(surface))
        caps = {}
        for shape, tint in pieces:
            for ring in shape.interiors:
                hole = sh.Polygon(ring)
                if not 30000 <= hole.area <= 1250000:
                    continue
                ids = columns.query(hole, predicate='intersects')
                approved = lab is not None and base + y == -1600 and lab.equals(hole)
                if not approved and (len(ids) != 1 or hole.hausdorff_distance(columns.geometries[ids[0]]) > 15):
                    continue
                if slab.covers(hole) and not len(barriers.query(hole, predicate='intersects')):
                    caps[hole] = (hole, base + y, tint)
        index = sh.STRtree(list(caps))
        for h, rings in entries:
            if h != y or len(rings) == 1:
                continue
            for j in range(len(rings) - 1, 0, -1):
                pick = sh.Polygon(np.reshape(rings[j], (-1, 2)))
                ids = index.query(pick, predicate='intersects')
                if len(ids) == 1 and pick.hausdorff_distance(index.geometries[ids[0]]) <= 15:
                    hole = index.geometries[ids[0]]
                    finishes[y, hole] = caps[hole]
                    del rings[j]
    if lab is not None and len(rooms['10-B512'][1]) != 1:
        raise ValueError('10-B512 no longer has a clear, supported column footprint.')
    print(len(finishes), 'interior column finishes')
    return list(finishes.values())
