"""Leave out the upright faces that stand buried inside a wall or a stair tread.

The visitor draws every layer of a wall, and every piece of a tread, as a closed box of its own. The
boxes overlap, so their sides stand inside the wall with their upper edge level with its top. Seen
from above those edges came through as dotted lines along the walls and stairs. `drop` takes the
buried part of each side away. The tops and the outer sides stay exactly as they were, and nothing
is added but the rest of a side that is only partly buried. `wall_posts.py` calls it last.
"""
import numpy as np
import shapely as sh

import wall_posts as wp

# Each top with the sides that belong to it: walls, then the two shades of tread.
TREADS = (0x9fb3a9, 0xa8bbb1)
SIDES = {wp.WALL: (wp.SIDE,), 0xbdd5c9: TREADS, 0xc8ded2: TREADS}
INSIDE = 6  # a side this close to the edge of the top is the outside of the wall
SHORTEST = 20  # shorter pieces are not worth a cut


def buried(faces, kept):
    """The sides to take away and, for those partly buried, (line, foot, top, colour) of what stays."""
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    colour, top, foot = faces[:, 0, 3], faces[:, :, 1].max(axis=1), faces[:, :, 1].min(axis=1)
    out, rest = set(), []
    for cap, sides in SIDES.items():
        caps = kept & flat & (colour == cap)
        uprights = kept & ~flat & np.isin(colour, sides)
        for y in np.intersect1d(faces[caps, 0, 1], top[uprights]):
            area = wp.sealed(wp.plan(faces[caps & (top == y)])).buffer(-INSIDE, join_style='mitre')
            if area.is_empty:
                continue
            quads = {}
            for i in np.flatnonzero(uprights & (top == y)):
                ends = np.unique(faces[i][:, [0, 2]], axis=0)
                if len(ends) == 2:
                    quads.setdefault((*map(int, ends.ravel()), int(foot[i]), int(colour[i])), []).append(int(i))
            keys = list(quads)
            lines = sh.linestrings(np.reshape([k[:4] for k in keys], (-1, 2, 2)).astype(float))
            cells = wp.Sheet(area)
            tree, squares = cells.tree, cells.tree.geometries
            touching = {}
            for a, b in tree.query(lines, predicate='intersects').T:
                touching.setdefault(int(a), []).append(b)
            for a, found in touching.items():
                line, key, members = lines[a], keys[a], quads[keys[a]]
                # The squares meet edge to edge. Close the seam between two of them.
                shown = line.difference(sh.union_all([squares[b].buffer(.01) for b in found]))
                if line.length - shown.length < SHORTEST:
                    continue
                pieces = [p for p in sh.get_parts(shown) if p.length > INSIDE + 2]
                if pieces and len(members) % 2:
                    continue  # one triangle, not a whole side
                out.update(members)
                rest += [(p, key[4], int(y), key[5]) for p in pieces]
    return out, rest


def drop(patch, hidden, faces, fixed):
    """`fixed` marks the triangles that belong to one drawing of the theatres only. They stay."""
    drawn = np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)
    every = np.concatenate([faces, drawn]).astype(int)
    kept = np.ones(len(every), bool)
    kept[list(hidden)] = False
    kept[:len(faces)] &= ~fixed
    out, rest = buried(every, kept)
    hidden.update(i for i in out if i < len(faces))
    # Start the patch's table again, without the points that nothing uses now.
    patch.points, patch.indices = {}, []
    for i, face in enumerate(drawn):
        if i + len(faces) not in out:
            patch.add(face[:, :3], face[0, 3])
    for line, foot, top, colour in rest:
        patch.side(line, foot, top, colour)
    return len(out), len(rest)
