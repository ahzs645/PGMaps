"""Close the bottom of each hall and stairwell that is open to the storeys below.

The exterior is a hollow shell. A selected floor cuts it at the slab, and through the openings in
that floor the map showed scraps of slab edge from each lower storey, with holes down to the ground.
This takes those scraps away and draws the floor that is really below: the nearest lower storey with
a floor there. The surfaces lie inside the building, so the complete exterior looks the same.

`prepare-exterior.py` runs it in a full rebuild. Run alone, it needs no model:
python3 scripts/indoor-maps/open_halls.py
"""
from concurrent.futures import ProcessPoolExecutor
import gzip
from itertools import repeat
import json

import numpy as np
import shapely as sh

from floor_tiles import HEADER, PAGE, public_tiles
from wall_posts import CUT, PIER, Patch, both, less, parts, plan, read, sealed, size, union

BELOW = 0xa9c3ce  # one step from the lower roofs' own colour, so a second run can tell the work is done
# Every slab with the storey it belongs to, from the lowest. Floor 1 has halls a metre below and above its entry.
SLABS = {-1000: '1', 0: '1', 1000: '1', 4400: '2', 7400: '3', 10400: '4'}
# The page extends whatever lies at height zero down into the terrain, and cuts Floor 1 5 mm above it.
ENTRY = 4
WELL = 0x8c9faa  # the sides of an opening. The page treats the exterior walls' own colours apart.
LEAST = .2e6  # a smaller opening is a crack between two drawings
GAP = 5e6  # a smaller opening further down reads as a hole in the floor round it
LEDGE = 450  # a narrower strip of a lower floor is no floor to look at


def floors_of(level, tile, folder):
    """{slab: where it has floor, rooms or walls}, from one storey's cutaway."""
    faces = read(level, tile, folder)[2]
    faces = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
    heights = faces[:, 0, 1]
    found = {slab: sealed(plan(faces[(heights >= slab) & (heights <= slab + CUT + 10)]), 5)
             for slab, storey in SLABS.items() if storey == level}
    # `wall_posts.py` leaves a lone pier out. The slab under it is no floor either.
    return {slab: union([p for p in parts(area) if size(p)[1] >= PIER]) for slab, area in found.items()}


def storeys(folder, tiles):
    levels = list(dict.fromkeys(SLABS.values()))
    with ProcessPoolExecutor(len(levels)) as pool:
        found = pool.map(floors_of, levels, (tiles[level] for level in levels), repeat(folder))
        return {slab: area for floors in found for slab, area in floors.items()}


def halls(faces, floors):
    """For each storey, its openings under a roof, with the scraps of slab edge round them."""
    faces = faces.astype(float)
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    footprints = sh.polygons(faces[:, :, [0, 2]])
    for slab in (s for s in SLABS if s > 1000):
        caps = union(footprints[flat & (np.abs(faces[:, 0, 1] - slab) < 60)])
        roof = sealed(union(footprints[(faces[:, :, 1].min(axis=1) > slab + 1500) & (sh.area(footprints) > 1000)]), 50)
        scraps = parts(less(both(caps, roof), floors[slab].buffer(5)), 100)
        openings = []
        for part in parts(sealed(union([caps, floors[slab]]), 60)):
            for ring in part.interiors:
                hole = sh.Polygon(ring)
                if hole.area > LEAST and hole.intersection(roof).area > .95 * hole.area:
                    openings += [hole, *(s for s in scraps if s.area < hole.area / 2 and s.distance(hole) < 60)]
        opening = less(sealed(union(openings), 60), floors[slab]).simplify(8)
        yield slab, union([p for p in parts(opening) if not p.buffer(-30).is_empty])


def bottoms(faces, floors):
    """(what to clear, what to draw) by the height of the slab, and the sides (line, low, high) round it."""
    clear, draw, sides = {}, {}, []
    for slab, opening in halls(faces, floors):
        rest, seen = opening, {}
        for lower in sorted((s for s in SLABS if s < slab), reverse=True):
            floor = both(rest, sealed(floors[lower], 200))
            floor = both(floor.buffer(-LEDGE / 2, join_style='mitre').buffer(LEDGE / 2 + 1, join_style='mitre'), rest)
            if not floor.is_empty:
                holes = [p for p in parts(less(rest, floor)) if p.area < min(GAP, floor.area / 4)
                         and p.boundary.intersection(floor.buffer(5)).length > .4 * p.length]
                floor = seen[lower] = both(union([floor, *holes]), rest)
                rest = less(rest, floor)
        # The storeys' outlines differ a little, and no floor is drawn under some walls.
        for piece in parts(rest, 100) if seen else ():
            met = {lower: floor.boundary.intersection(piece.buffer(5)).length for lower, floor in seen.items()}
            lower = max(met, key=met.get)
            if met[lower]:
                seen[lower] = union([seen[lower], piece])
        for lower, floor in seen.items():
            draw.setdefault(lower, []).append(floor)
            edge = floor.boundary
            for other in sorted(s for s in seen if s != lower):
                step = edge.intersection(seen[other].buffer(5))
                if other > lower:
                    sides.append((step, lower, other))
                edge = edge.difference(seen[other].buffer(5))
            sides.append((edge, lower, slab))
        for lower in (s for s in SLABS if s <= slab):
            clear.setdefault(lower, []).extend(seen.values())
    return {k: union(v) for k, v in clear.items()}, {k: union(v) for k, v in draw.items()}, sides


def repair(mesh, floors):
    """The exterior with its open halls closed below. The part that hides the terrain stays as it is."""
    version, n, size, common, plain = HEADER.unpack_from(mesh)
    points = np.frombuffer(mesh, '<i4', n * 4, HEADER.size).reshape(4, -1)
    order = np.frombuffer(mesh, '<i4', size, HEADER.size + n * 16).cumsum()
    if (points[3] == BELOW).any():
        return mesh
    faces = points.T[order[common:plain]].reshape(-1, 3, 4)
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    footprints = sh.polygons(faces[:, :, [0, 2]].astype(float))
    clear, draw, sides = bottoms(faces, floors)
    patch, keep = Patch(), np.ones(len(faces), bool)
    for slab, area in clear.items():
        near = np.flatnonzero(flat & (np.abs(faces[:, 0, 1] - slab) < 60))
        met = near[sh.STRtree(footprints[near]).query(area, predicate='intersects')]
        near = np.zeros(len(faces), bool)
        near[met[sh.area(sh.intersection(footprints[met], area)) > 1]] = True
        keep &= ~near
        for y, colour in {(int(f[0, 1]), int(f[0, 3])) for f in faces[near]}:
            same = near & (faces[:, 0, 1] == y) & (faces[:, 0, 3] == colour)
            patch.cap(union([p for p in parts(less(plan(faces[same]), area)) if not p.buffer(-3).is_empty]), y, colour)
    for slab, area in draw.items():
        patch.cap(area, slab or ENTRY, BELOW)
        print(f'slab at {slab / 1000:g} m: {area.area / 1e6:.0f} m2 seen from above')
    # The shell already has walls round some openings, but none within Floor 1.
    upright = faces[(np.ptp(faces[:, :, 1], axis=1) > 0) & (sh.area(footprints) < 1)]
    lines = sh.linestrings([[f[f[:, [0, 2]].sum(axis=1).argmin()][[0, 2]], f[f[:, [0, 2]].sum(axis=1).argmax()][[0, 2]]]
                            for f in upright])
    for line, low, high in sides:
        for bottom, top in zip(SLABS, list(SLABS)[1:]):
            if not low <= bottom < high:
                continue
            there = (upright[:, :, 1].min(axis=1) < bottom + 500) & (upright[:, :, 1].max(axis=1) > top - 500)
            walls = lines[there]
            walls = walls[sh.STRtree(walls).query(line, predicate='dwithin', distance=150)]
            rest = line.difference(sh.union_all(walls).buffer(150)).simplify(10)
            found = [l for l in sh.get_parts(rest) if l.geom_type == 'LineString' and l.length > 60]
            if found:
                patch.side(sh.multilinestrings(found), bottom or ENTRY, top or ENTRY, WELL)
    print(len(patch.indices) // 3, 'triangles in,', int((~keep).sum()), 'out')
    added = np.array(list(patch.points), dtype='<i4').reshape(-1, 4)
    order = np.concatenate([order[:common], order[common:plain][np.repeat(keep, 3)], n + np.array(patch.indices, int),
                            order[plain:]])
    plain = plain - 3 * int((~keep).sum()) + len(patch.indices)
    return (HEADER.pack(version, n + len(added), len(order), common, plain)
            + np.concatenate([points, added.T], axis=1).astype('<i4').tobytes()
            + np.diff(order, prepend=0).astype('<i4').tobytes() + mesh[HEADER.size + 16 * n + 4 * size:])


def build(folder=PAGE):
    tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
    path = folder / 'campus-exterior.bin'
    path.write_bytes(gzip.compress(repair(gzip.decompress(path.read_bytes()), storeys(folder, tiles)), mtime=0))


if __name__ == '__main__':
    build()
