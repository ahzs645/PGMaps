"""Split coplanar paint at build time, before it reaches either GPU.

A roof support and a slab can have identical depths across a large area,
yet be triangulated differently. The winning material then varies with
the camera. Keep the union at the measured height, paint each part once.
"""
from collections import defaultdict

import numpy as np
import shapely as sh


# Underlays first. A structural wall takes precedence over the return at
# the end of a step. Keep the glazing under its frame, the solid deck
# over a flush post foot, and thresholds over a walking tint.
PRIORITY = {
    0xb6cfd9: -3, 0x617e91: -3, 0x274654: -3, 0xaac3ce: -2, 0x83b4bf: -2,
    0xdcebf2: -1, 0xc6d8de: -1, 0x355968: -1, 0x305465: -1,
    0x84abcb: -1, 0x9ecbf1: 1,
}


def conflicts(faces, tolerance=0.5):
    """Yield overlaps beyond the rounding tolerance on a shared integer plane."""
    a, b, c = faces[:, :, :3].astype(np.int64).transpose(1, 0, 2)
    n = np.cross(b - a, c - a)
    # A primitive normal and a signed offset give an exact, winding-independent
    # key, including inclined faces and walls at any bearing. Ignore zero area.
    n //= np.maximum(np.gcd.reduce(n, axis=1), 1)[:, None]
    axis = np.abs(n).argmax(1)
    n *= np.sign(n[np.arange(len(n)), axis])[:, None]
    planes = np.column_stack([n, (n * a).sum(1)])
    keys, groups = np.unique(planes, axis=0, return_inverse=True)
    groups = groups.ravel()
    colour = faces[:, 0, 3]
    low = np.full(len(keys), 0xffffff)
    high = np.zeros(len(keys), dtype=int)
    np.minimum.at(low, groups, colour)
    np.maximum.at(high, groups, colour)
    mixed = (low != high) & (keys[:, :3] != 0).any(1)
    selected = np.flatnonzero(mixed[groups])
    selected = selected[np.argsort(groups[selected], kind='stable')]
    for ids in np.split(selected, np.flatnonzero(np.diff(groups[selected])) + 1):
        if not len(ids):
            continue
        # Drop the dominant axis for a well-conditioned planar projection.
        drop = axis[ids[0]]
        xy = np.delete(faces[ids, :, :3], drop, axis=2)
        polygons = sh.polygons(xy)
        i, j = sh.STRtree(polygons).query(polygons)
        pairs = (i < j) & (colour[ids[i]] != colour[ids[j]])
        i, j = i[pairs], j[pairs]
        # Independently rounded edges on adjacent treads can leave long
        # slivers. Allow half a grid unit (0.5 mm) per rounded edge.
        overlap = sh.intersection(polygons[i], polygons[j])
        keep = sh.area(overlap) > 0
        keep[keep] = ~sh.is_empty(sh.buffer(overlap[keep], -tolerance))
        if keep.any():
            yield ids, polygons, keys[groups[ids[0]]], drop, i[keep], j[keep]


def split_paint(faces, *, variants=()):
    """Return replacements for the covered triangles only. Preserve winding."""
    replacements = {}

    def priority(index):
        # Optional panels yield to permanent walls. A shared jamb must
        # still be solid when an inner door in a joined room disappears.
        stage = sum(index >= start for start in variants)
        return -stage, PRIORITY.get(faces[index, 0, 3], 0)

    for ids, polygons, plane, drop, left, right in conflicts(faces):
        cuts = defaultdict(list)
        for i, j in zip(left, right):
            # Break ties by original draw order, as for an exact depth match.
            if priority(ids[i]) > priority(ids[j]):
                i, j = j, i
            cuts[i].append(polygons[j])
        for i, masks in cuts.items():
            index = ids[i]
            rest = sh.difference(polygons[i], sh.union_all(masks, grid_size=1), grid_size=1)
            triangles = sh.constrained_delaunay_triangles(rest)
            clockwise = not sh.is_ccw(polygons[i].exterior)
            new = []
            for triangle in sh.get_parts(sh.orient_polygons(triangles, exterior_cw=clockwise)):
                for xy in triangle.exterior.coords[:-1]:
                    xyz = list(map(round, xy))
                    xyz.insert(drop, 0)
                    xyz[drop] = round((plane[3] - plane[:3] @ xyz) / plane[drop])
                    new.append((*xyz, int(faces[index, 0, 3])))
            replacements[index] = new
    return replacements


def resolve_shell_overlaps(vertices, walls, surfaces):
    """Keep the terrain-clipped skirt and the terrain-replacing surfaces separate."""
    faces = np.array(list(vertices), dtype=np.int64)[np.reshape(walls + surfaces, (-1, 3))]
    replacements = split_paint(faces)
    start = 0
    for indices in (walls, surfaces):
        result = []
        for offset in range(0, len(indices), 3):
            index = start + offset // 3
            if index in replacements:
                result.extend(vertices.setdefault(p, len(vertices)) for p in replacements[index])
            else:
                result.extend(indices[offset:offset + 3])
        start += len(indices) // 3
        indices[:] = result


def resolve_floor_overlaps(level, faces, omit, vertices, order, common, plain, depth, *, optional, frames):
    """Split the visible drawing and the optional panels, preserving the seating and depth passes."""
    # The visitor base sheet and our additions have different local origins.
    # In mapFloors.ts the two visitor tints below are shifted and thresholds
    # are trimmed. Keep these adjusted, mode-dependent triangles on the sheet.
    active = ~np.isin(faces[:, 0, 3], [0x9ecbf1, 0xf7f7f5])
    retired = np.asarray([*omit, *optional], dtype=int) // 3
    active[retired[retired < len(active)]] = False
    visitor = np.flatnonzero(active)
    source = faces[visitor].copy()
    source[:, :, 1] += {'B': -2200, '1': -1000, '2': 4400, '3': 7400, '4': 10400}[level]
    indices = np.reshape(order[depth:common], (-1, 3))
    points = np.array(vertices)
    detail = points[indices]
    panels = np.reshape(frames['indices'], (-1, 3))
    start = len(detail) + len(source)
    joined = frames.get('joinedEnd', len(frames['indices'])) // 3
    replacements = split_paint(np.concatenate([detail, source, points[panels]]),
                               variants=(start, start + joined))
    points = {tuple(p): i for i, p in enumerate(vertices)}
    keep = np.ones(len(indices), dtype=bool)
    extra = []
    for index, triangles in sorted(replacements.items()):
        if index >= start:
            break
        if index < len(indices):
            keep[index] = False
        else:
            # The public visitor tile and its offsets remain unchanged.
            omit.append(3 * int(visitor[index - len(indices)]))
        extra.extend(points.setdefault(p, len(points)) for p in triangles)
    ids = []
    for i, triangle in enumerate(panels):
        if start + i in replacements:
            ids.extend(points.setdefault(p, len(points)) for p in replacements[start + i])
        else:
            ids.extend(triangle.tolist())
        if 'joinedEnd' in frames and i + 1 == joined:
            frames['joinedEnd'] = len(ids)
    frames['indices'] = ids
    result = order[:depth] + indices[keep].ravel().tolist() + extra
    return list(points), result + order[common:], len(result), plain + len(result) - common
