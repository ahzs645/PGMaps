"""Public exterior landmarks for campus photographs, compiled by prepare-exterior.py.

All geometry stays in visitor millimetres. Positive IDs refer to the pinned
RVT. A corner or eave on the combined exterior can span several elements,
so derived edges have negative IDs. No interior drawings enter the packet.
"""
from collections import Counter, defaultdict
import gzip
import json

import numpy as np
import shapely as sh

from floor_tiles import decode, digest


def segments(plan):
    for line in sh.get_parts(plan):
        points = np.rint(np.array(line.coords) * 1000).astype(int)
        yield from zip(points, points[1:])


def intervals(levels):
    """Combine contiguous storey spans without spanning a void."""
    (start, end), *higher = sorted(levels)
    for bottom, top in higher:
        if bottom > end:
            yield start, end
            start = bottom
        end = max(end, top)
    yield start, end


def shell_edges(bands):
    """Ignore flush storey seams and merge vertical corners between storeys."""
    walls, edges, corners = [], [], defaultdict(list)
    for band, above, bottom, top in bands:
        boundary = band.boundary.simplify(0.04)
        # Avoid marking a parapet where another wall continues above it.
        for a, b in segments(boundary.difference(above.buffer(0.1))):
            if np.linalg.norm(b - a) > 600:
                edges.append(('roofline', [a[0], top, a[1]], [b[0], top, b[1]]))
        if top - bottom < 600:
            # Only the eave is useful on the thin loading canopy.
            continue
        for a, b in segments(boundary):
            if np.linalg.norm(b - a) >= 180:
                walls.append((a, b, bottom, top))
        for ring in sh.get_parts(boundary):
            points = np.rint(np.array(ring.coords[:-1]) * 1000).astype(int)
            sides = np.roll(points, -1, axis=0) - points
            lengths = np.linalg.norm(sides, axis=1)
            for i, point in enumerate(points):
                if min(lengths[i - 1], lengths[i]) < 200:
                    continue
                dot = sides[i - 1] @ sides[i] / (lengths[i - 1] * lengths[i])
                if dot < 0.9:
                    corners[tuple(point)].append((bottom, top))
    for (x, z), levels in corners.items():
        for start, end in intervals(levels):
            edges.append(('corner', [x, start, z], [x, end, z]))
    return walls, edges


def spans(walls, instances):
    """Fit a native oriented span to one parallel visible wall, never a floor void.

    The original model can have recessed glazing. Clip the visible extent to
    each storey and merge the resulting spans before drawing the frame.
    """
    tree = sh.STRtree(sh.linestrings([wall[:2] for wall in walls]))
    for key, kind, box in instances:
        box = np.array(box)
        bottom, top = box[:, 1].min(), box[:, 1].max()
        if top - bottom < (1500 if kind == 'door' else 350):
            continue
        base = box[:4, [0, 2]]
        centre = base.mean(axis=0)
        # The glazing under the 04 steps is hidden behind the stair mass.
        if 18000 < centre[0] < 33000 and 80000 < centre[1] < 86000:
            continue
        along = max(base[1] - base[0], base[3] - base[0], key=np.linalg.norm)
        width = np.linalg.norm(along)
        if width < 250:
            continue
        curved = 13000 < centre[0] < 17000 and 58000 < centre[1] < 70000
        candidates = []
        for index in tree.query(sh.Point(centre), predicate='dwithin', distance=900 if curved else 400):
            a, b, low, high = walls[index]
            if top <= low or bottom >= high:
                continue
            length = np.linalg.norm(b - a)
            axis = (b - a) / length
            if abs(axis @ along) < width * (0.94 if curved else 0.995):
                continue
            u = (centre - a) @ axis
            left, right = max(0, u - width / 2), min(length, u + width / 2)
            if right - left < 0.65 * width:
                continue
            gap = np.linalg.norm(centre - a - u * axis)
            span = (max(bottom, low), min(top, high))
            candidates.append((gap, index, a + axis * left, a + axis * right, span))
        if not candidates:
            continue
        # A pane crossing two drawing bands still has just one frame.
        _, _, a, b, _ = min(candidates, key=lambda x: x[:2])
        levels = [span for _, _, p, q, span in candidates
                  if min(np.linalg.norm(a - p), np.linalg.norm(a - q)) < 100
                  and min(np.linalg.norm(b - p), np.linalg.norm(b - q)) < 100]
        start, end = max(intervals(levels), key=lambda span: span[1] - span[0])
        if end - start < 0.85 * (top - bottom):
            continue
        yield kind, key, a, b, start, end


def openings(walls, instances, move=lambda centre, sill, head: (sill, head)):
    """The four sides of each opening, on the storey where it really stands."""
    for kind, key, a, b, start, end in spans(walls, instances):
        start, end = move((a + b) / 2000, start, end)
        corners = [[p[0], y, p[1]] for y, p in [(start, a), (start, b), (end, b), (end, a)]]
        for a, b in zip(corners, corners[1:] + corners[:1]):
            yield kind, key, a, b


def native_edges(groups, kind, vertices):
    """Keep the long creases, not triangulation diagonals or rows of balusters."""
    rail = kind == 'railing'
    for key, triangles in groups.items():
        faces = np.array(triangles, dtype=float)
        a, b, c = faces.transpose(1, 0, 2)
        norm = np.cross(b - a, c - a)
        norm /= np.maximum(1, np.linalg.norm(norm, axis=1))[:, None]
        lines = defaultdict(list)
        for i in range(3):
            start, end = faces[:, i], faces[:, (i + 1) % 3]
            run = np.linalg.norm((end - start)[:, [0, 2]], axis=1)
            for j in np.flatnonzero(run > (260 if rail else 600)):
                edge = tuple(sorted([tuple(start[j]), tuple(end[j])]))
                lines[edge].append(norm[j])
        chosen = []
        for (a, b), normals in sorted(lines.items(), key=lambda row: -sum(v[1] for v in row[0])):
            if a not in vertices or b not in vertices:
                continue
            if len(normals) == 2 and abs(normals[0] @ normals[1]) > 0.98:
                continue
            # Select one top edge per rail or roof lip. The underside and
            # opposite edge have almost identical endpoints in plan.
            a, b = np.array(a), np.array(b)
            pair = np.stack([a, b])[:, [0, 2]]
            if any(np.max(abs(pair - other)) < 100 or np.max(abs(pair - other[::-1])) < 100
                   for other in chosen):
                continue
            chosen.append(pair)
            yield kind, int(key), a, b


def slope_edges(slopes):
    """Eaves and corners of a roof whose height varies along the wall."""
    walls, edges, corners = [], [], defaultdict(list)
    for a, b, lows, tops, outside in slopes:
        a, b = np.rint(np.array([a, b]) * 1000).astype(int)
        length = np.linalg.norm(b - a)
        if length > 600:
            edges.append(('roofline', [a[0], tops[0], a[1]], [b[0], tops[1], b[1]]))
        if outside and length >= 180:
            walls.append((a, b, max(lows), min(tops)))
            for p, top in zip((a, b), tops):
                corners[tuple(p)].append(((b - a) / length, max(lows), top))
    for (x, z), sides in corners.items():
        if len(sides) == 2 and sides[0][0] @ sides[1][0] < 0.9:
            edges.append(('corner', [x, sides[0][1], z], [x, min(top for *_, top in sides), z]))
    return walls, edges


def pin_shell(folder):
    """Tie the landmarks to the exterior in `folder`, after a change that moves none of them."""
    path = folder / 'campusPhotoEdges.bin'
    packet = json.loads(gzip.decompress(path.read_bytes()))
    packet['shell'] = digest(gzip.decompress((folder / 'campus-exterior.bin').read_bytes()))
    path.write_bytes(gzip.compress(json.dumps(packet, separators=(',', ':')).encode(), mtime=0))


def photo_edges(mesh, bands, native, slopes, move):
    rows = []

    def edge(kind, key, a, b):
        a, b = sorted(tuple(np.rint(point).astype(int).tolist()) for point in [a, b])
        return (kind, key, *a, *b)

    raw = gzip.decompress(mesh)
    faces, _ = decode(raw)
    vertices = set(map(tuple, faces[:, :, :3].reshape(-1, 3)))
    walls, outline = shell_edges(bands)
    more, eaves = slope_edges(slopes)
    walls, outline = walls + more, outline + eaves
    for index, (kind, a, b) in enumerate(outline, 1):
        rows.append(edge(kind, -index, a, b))
    for row in openings(walls, native['openings'], move):
        rows.append(edge(*row))
    for kind, group in [('roofline', 'roofs'), ('railing', 'railings')]:
        for row in native_edges(native[group], kind, vertices):
            rows.append(edge(*row))
    counts = Counter(kind for kind, *_ in rows)
    print('Exterior photo edges:', dict(counts))
    if len(counts) != 5:
        raise ValueError('Missing a class of exterior photo landmarks.')
    # Apply the same visibility and minimum size rules to the comparison.
    revit = sorted(edge(*row) for row in openings(walls, native['revit'], move))
    packet = dict(shell=digest(raw), edges=sorted(set(rows)), revit=revit)
    return gzip.compress(json.dumps(packet, separators=(',', ':')).encode(), mtime=0)
