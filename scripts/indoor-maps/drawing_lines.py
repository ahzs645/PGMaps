"""Sorts the line work of a floor plan drawing into walls, doors, windows, stairs, columns and fixtures, and packs it small.

It holds nothing of the campus drawing, which is private (docs/indoor-maps.md, "See the floor plan drawing over ours").
Lines are rows of x0, z0, x1, z1 in metres. An arc is a row of the centre, the radius, the degrees it turns, and its two
ends: cx, cz, r, turn, x0, z0, x1, z1.

`packed` gives whole centimetres, the first point of a line as it is and each next one as a step from the one before it.
"""
from collections import defaultdict
import math

import numpy as np
import shapely as sh

SAG = 0.01  # how far a chord may leave its arc
LAYERS = ('walls', 'doors', 'windows', 'stairs', 'columns', 'fixtures')


def length(lines):
    return np.hypot(lines[:, 2] - lines[:, 0], lines[:, 3] - lines[:, 1])


def heading(lines):
    return np.degrees(np.arctan2(lines[:, 3] - lines[:, 1], lines[:, 2] - lines[:, 0])) % 180


def runs(lines, shortest=2):
    """Lines that go on from one end to the next, where just two of them meet: lists of row numbers in order."""
    ends = defaultdict(list)
    keys = np.rint(lines * 1000).astype(int)
    for i, (a, b, c, d) in enumerate(keys.tolist()):
        ends[a, b].append(i)
        ends[c, d].append(i)
    left, found = set(range(len(lines))), []
    for start in range(len(lines)):
        if start not in left:
            continue
        chain, points = [start], [tuple(keys[start][:2].tolist()), tuple(keys[start][2:].tolist())]
        left.discard(start)
        for side in (1, 0):
            while len(ends[points[-1 if side else 0]]) == 2:
                here = points[-1 if side else 0]
                nxt = next((i for i in ends[here] if i in left), None)
                if nxt is None:
                    break
                left.discard(nxt)
                a, b = tuple(keys[nxt][:2].tolist()), tuple(keys[nxt][2:].tolist())
                far = b if a == here else a
                if side:
                    chain.append(nxt)
                    points.append(far)
                else:
                    chain.insert(0, nxt)
                    points.insert(0, far)
        if len(chain) >= shortest:
            found.append((chain, np.array(points) / 1000))
    return found


def circle(points):
    """Centre, radius and the largest distance of a point from it."""
    x, z = points.T
    m = np.stack([x, z, np.ones(len(x))], 1)
    (a, b, c), *_ = np.linalg.lstsq(m, x * x + z * z, rcond=None)
    r = math.sqrt(max(c + a * a / 4 + b * b / 4, 0))
    return a / 2, b / 2, r, float(np.abs(np.hypot(x - a / 2, z - b / 2) - r).max())


def bent(lines, longest=0.36):
    """Arcs that are drawn as short straight pieces: the arcs, and which rows they were."""
    short = np.flatnonzero((length(lines) <= longest) & (length(lines) > 0.001))
    arcs, used = [], []
    for chain, points in runs(lines[short], 5):
        way = np.degrees(np.unwrap(np.arctan2(*np.diff(points, axis=0).T[::-1])))
        turns = np.diff(way)
        if not (np.all(turns > 0.3) or np.all(turns < -0.3)) or np.abs(turns).max() > 40:
            continue
        cx, cz, r, off = circle(points)
        if off > 0.012 or r > 3:
            continue
        turn = abs(way[-1] - way[0]) * len(chain) / (len(chain) - 1)
        arcs.append([cx, cz, r, min(turn, 360), *points[0], *points[-1]])
        used += short[chain].tolist()
    return np.array(arcs).reshape(-1, 8), np.array(sorted(used), int)


def round_off(arc, middle):
    """An arc as few points, each chord within SAG of it. `middle` is any point on it, which says on what side it runs."""
    cx, cz, r, turn, x0, z0, x1, z1 = arc
    a0, a1, am = (math.atan2(z - cz, x - cx) for x, z in ((x0, z0), (x1, z1), middle))
    ahead = (a1 - a0) % (2 * math.pi) or 2 * math.pi
    sweep = ahead if (am - a0) % (2 * math.pi) <= ahead else ahead - 2 * math.pi
    if turn >= 359:
        sweep = 2 * math.pi
    step = 2 * math.acos(max(0.0, 1 - SAG / r)) if r > SAG else math.pi / 2
    count = max(3 if turn >= 359 else 1, math.ceil(abs(sweep) / step))
    a = a0 + sweep * np.arange(count + 1) / count
    return np.stack([cx + r * np.cos(a), cz + r * np.sin(a)], 1)


class Near:
    """The lines whose ends or bodies come near a point."""

    def __init__(self, lines):
        self.lines, self.tree = lines, sh.STRtree(sh.linestrings(lines.reshape(-1, 2, 2)))

    def of(self, x, z, reach):
        return self.tree.query(sh.Point(x, z), predicate='dwithin', distance=reach)


def swings(arcs, lines):
    """Doors: an arc of a leaf's width whose leaf is drawn from the hinge to one end of it.

    Each is the hinge, the latch (where the leaf shuts), the tip of the leaf as drawn open, and whether the leaf was seen.
    Returns the doors, which arcs they are and the rows of `lines` that draw the leaves."""
    doors, which, leaves = [], [], set()
    if not len(arcs) or not len(lines):
        return doors, which, leaves
    near, size = Near(lines), length(lines)
    for i, (cx, cz, r, turn, x0, z0, x1, z1) in enumerate(arcs.tolist()):
        if not 0.4 <= r <= 1.6 or not 12 <= turn <= 190:
            continue
        best = None
        around = near.of(cx, cz, 0.13)
        for tip, latch in (((x0, z0), (x1, z1)), ((x1, z1), (x0, z0))):
            rows = []
            for k in around:
                a, b = lines[k, :2], lines[k, 2:]
                if size[k] < 0.75 * r or size[k] > 1.12 * r:
                    continue
                far = min(max(math.dist(a, (cx, cz)), math.dist(b, tip)), max(math.dist(b, (cx, cz)), math.dist(a, tip)))
                if far < 0.16:
                    rows.append((far, int(k)))
            if rows and (best is None or (len(rows), -min(rows)[0]) > (len(best[0]), -min(best[0])[0])):
                best = (rows, tip, latch)
        if best is None:
            continue
        rows, tip, latch = best
        doors.append([cx, cz, *latch, *tip])
        which.append(i)
        leaves.update(k for _, k in rows)
        # The ends of a leaf that is drawn as a thin box.
        u = np.subtract(tip, (cx, cz)) / r
        for k in near.of(*tip, 0.07):
            if size[k] < 0.07:
                leaves.add(int(k))
        for k in around:
            if size[k] < 0.07 and abs(np.dot(u, lines[k, 2:] - lines[k, :2])) < 0.5 * size[k] + 0.005:
                leaves.add(int(k))
    return doors, which, leaves


def straight_swings(lines):
    """Doors with a straight line in place of the arc: a leaf, and from its tip a line to where it shuts, at half a right angle.

    A shaft's cross makes the same corner, but it has a wall where a door has its opening."""
    size, doors, used = length(lines), [], set()
    ends = lines.reshape(-1, 2)
    tree = sh.STRtree(sh.points(ends))
    near = Near(lines)
    for c in np.flatnonzero((size > 0.8) & (size < 2.1)).tolist():
        for tip, latch in ((lines[c, :2], lines[c, 2:]), (lines[c, 2:], lines[c, :2])):
            leaf = None
            for e in tree.query(sh.Point(tip), predicate='dwithin', distance=0.05).tolist():
                k, hinge = e // 2, ends[e ^ 1]
                if k == c or not 1.33 < size[c] / size[k] < 1.5 or abs(math.dist(hinge, latch) / size[k] - 1) > 0.09:
                    continue
                middle = (hinge + latch) / 2
                way = math.degrees(math.atan2(*(latch - hinge)[::-1])) % 180
                shut = [w for w in near.of(*middle, 0.06).tolist() if w not in (c, k)
                        and abs((heading(lines[w:w + 1])[0] - way + 90) % 180 - 90) < 8 and size[w] > 0.2]
                if not shut:
                    leaf = (k, hinge)
                    break
            if leaf:
                doors.append([*leaf[1], *latch, *tip])
                used.update((c, leaf[0]))
                break
    return doors, used


def beside(lines, least, low, high, share, tilt=1.0):
    """Pairs of rows that run side by side, `low` to `high` apart, over `share` of the shorter one."""
    size, way = length(lines), heading(lines)
    some = np.flatnonzero(size >= least)
    if len(some) < 2:
        return np.zeros((0, 2), int), np.zeros(0)
    geo = sh.linestrings(lines[some].reshape(-1, 2, 2))
    i, j = sh.STRtree(geo).query(geo, predicate='dwithin', distance=high)
    i, j = some[i], some[j]
    ok = (i < j) & (np.abs((way[i] - way[j] + 90) % 180 - 90) < tilt)
    i, j = i[ok], j[ok]
    a, u = lines[i, :2], (lines[i, 2:] - lines[i, :2]) / size[i, None]
    p, q = lines[j, :2] - a, lines[j, 2:] - a
    off = np.abs((p + q)[:, 0] * u[:, 1] - (p + q)[:, 1] * u[:, 0]) / 2
    s, t = (p * u).sum(1), (q * u).sum(1)
    both = np.minimum(size[i], np.maximum(s, t)) - np.maximum(0, np.minimum(s, t))
    ok = (off >= low) & (off <= high) & (both >= share * np.minimum(size[i], size[j]))
    return np.stack([i[ok], j[ok]], 1), off[ok]


def groups(count, pairs):
    """Rows joined by pairs: the group number of each."""
    at = list(range(count))

    def top(i):
        while at[i] != i:
            at[i] = at[at[i]]
            i = at[i]
        return i
    for i, j in np.asarray(pairs).tolist():
        at[top(i)] = top(j)
    return np.array([top(i) for i in range(count)], int)


def treads(lines):
    """Rows that are steps: four or more alike, side by side at the depth of a tread."""
    size = length(lines)
    pairs, off = beside(lines, 0.7, 0.2, 0.42, 0.85)
    if not len(pairs):
        return np.zeros(len(lines), bool)
    alike = (np.abs(size[pairs[:, 0]] - size[pairs[:, 1]]) < 0.15) & (size[pairs].max(1) < 6)
    group = groups(len(lines), pairs[alike])
    # Count the places across the run, as a tread and its nosing can lie on one another.
    found = np.zeros(len(lines), bool)
    order = np.argsort(group, kind='stable')
    for rows in np.split(order, np.flatnonzero(np.diff(group[order])) + 1):
        if len(rows) < 4:
            continue
        a = np.radians(heading(lines[rows[:1]]))[0]
        mid = lines[rows].reshape(-1, 2, 2).mean(1)
        across = np.sort(mid @ [-math.sin(a), math.cos(a)])
        if (np.diff(across) > 0.15).sum() >= 3:
            found[rows] = True
    return found


def boxes(lines):
    """Closed outlines of four straight sides that touch nothing else: rows of each, and its length and width."""
    found = []
    for chain, points in runs(lines, 4):
        if len(chain) <= 6 and math.dist(points[0], points[-1]) < 0.002:
            box = sh.Polygon(points).minimum_rotated_rectangle
            if box.geom_type != 'Polygon' or not box.area:
                continue
            c = np.array(box.exterior.coords)
            a, b = sorted((math.dist(c[0], c[1]), math.dist(c[1], c[2])))
            if sh.Polygon(points).area > 0.9 * box.area:
                found.append((chain, b, a))
    return found


def sort_out(lines, arcs, small=()):
    """The layer of every line and arc, and the doors. `small` marks rows that come from a fixture's own symbol."""
    line_kind = np.array(['walls'] * len(lines), dtype='<U8')
    arc_kind = np.array(['walls'] * len(arcs), dtype='<U8')
    doors, which, leaves = swings(arcs, lines)
    arc_kind[which] = 'doors'
    line_kind[list(leaves)] = 'doors'
    more, used = straight_swings(np.where((line_kind == 'walls')[:, None], lines, 0))
    doors += more
    line_kind[list(used)] = 'doors'
    size = length(lines)
    free = line_kind == 'walls'
    steps = treads(np.where(free[:, None], lines, 0))
    line_kind[steps & free] = 'stairs'
    # Glass: a thin box in the line of a wall.
    free = line_kind == 'walls'
    for chain, long, wide in boxes(lines):
        if not free[chain].all():
            continue
        if wide <= 0.075 and 0.25 <= long:
            line_kind[chain] = 'windows'
        elif wide >= 0.1 and long <= 1.3 and long < 3.2 * wide:
            line_kind[chain] = 'columns'
    full = (arcs[:, 3] >= 359) if len(arcs) else np.zeros(0, bool)
    if len(arcs):
        arc_kind[full & (arcs[:, 2] >= 0.08) & (arcs[:, 2] <= 0.6)] = 'columns'
        arc_kind[full & (arcs[:, 2] < 0.08)] = 'fixtures'
        arc_kind[~full & (arc_kind == 'walls') & (arcs[:, 2] < 0.4)] = 'fixtures'
    # What joins up into something small and stands on its own is no wall, unless a door hangs on it.
    jambs = sh.multipoints([p for q in doors for p in (q[:2], q[2:4])]) if doors else None
    free = np.flatnonzero(line_kind == 'walls')
    if len(free):
        geo = sh.linestrings(lines[free].reshape(-1, 2, 2))
        i, j = sh.STRtree(geo).query(geo, predicate='dwithin', distance=0.012)
        group = groups(len(free), np.stack([i, j], 1)[i < j])
        order = np.argsort(group, kind='stable')
        for rows in np.split(order, np.flatnonzero(np.diff(group[order])) + 1):
            box = lines[free[rows]].reshape(-1, 2)
            if (np.ptp(box, axis=0).max() < 2.6 and not (len(rows) <= 6 and size[free[rows]].max() > 0.7)
                    and (jambs is None or sh.multilinestrings(lines[free[rows]].reshape(-1, 2, 2)).distance(jambs) > 0.2)):
                line_kind[free[rows]] = 'fixtures'
    small = np.asarray(small, int)
    if len(small):
        line_kind[small[np.isin(line_kind[small], ('walls', 'columns'))]] = 'fixtures'
    return line_kind, arc_kind, doors


def along(lines, spans, reach=0.16):
    """Rows that lie along one of `spans`, such as windows that are known already."""
    if not len(spans):
        return np.zeros(len(lines), bool)
    size, way = length(lines), heading(lines)
    middle = sh.points(lines.reshape(-1, 2, 2).mean(1))
    i, j = sh.STRtree(sh.linestrings(spans.reshape(-1, 2, 2))).query(middle, predicate='dwithin', distance=reach)
    ok = (np.abs((way[i] - heading(spans)[j] + 90) % 180 - 90) < 4) & (size[i] < length(spans)[j] + 0.3) & (size[i] > 0.1)
    found = np.zeros(len(lines), bool)
    found[i[ok]] = True
    return found


def one_of_each(lines, near=0.003):
    """Lines that lie on one another or run on from one another become one line. No point moves more than `near`."""
    size = length(lines)
    lines = lines[size > near]
    if not len(lines):
        return lines
    middle = lines.reshape(-1, 2).mean(0)
    lines = lines - np.tile(middle, 2)
    a, b = lines[:, :2], lines[:, 2:]
    size, way = length(lines), np.radians(heading(lines))
    turn = np.stack([np.cos(way), np.sin(way)], 1)
    off = a[:, 0] * -turn[:, 1] + a[:, 1] * turn[:, 0]
    s, t = (a * turn).sum(1), (b * turn).sum(1)
    low, high = np.minimum(s, t), np.maximum(s, t)
    left = np.ones(len(lines), bool)
    geo = sh.linestrings(lines.reshape(-1, 2, 2))
    tree, out = sh.STRtree(geo), []
    for i in np.argsort(-size, kind='stable'):
        if not left[i]:
            continue
        left[i] = False
        u = turn[i]
        n = np.array([-u[1], u[0]])
        lo, hi = low[i], high[i]
        ends = off[i]
        while True:
            line = sh.LineString([u * lo + n * ends, u * hi + n * ends])
            more = [k for k in tree.query(line, predicate='dwithin', distance=near) if left[k]
                    and abs(a[k] @ n - ends) <= near and abs(b[k] @ n - ends) <= near]
            if not more:
                break
            left[more] = False
            along = np.concatenate([a[more] @ u, b[more] @ u])
            lo, hi = min(lo, along.min()), max(hi, along.max())
        out.append([*(u * lo + n * ends), *(u * hi + n * ends)])
    return np.array(out) + np.tile(middle, 2)


def uncovered(lines, near=0.005):
    """Without the lines that lie along longer ones for their whole length, no more than `near` metres off."""
    if not len(lines):
        return lines
    size, way = length(lines), heading(lines)
    count = np.maximum(3, np.ceil(size / 0.1).astype(int) + 1)
    who = np.repeat(np.arange(len(lines)), count)
    t = np.concatenate([np.linspace(0, 1, n) for n in count])
    points = lines[who, :2] + (lines[who, 2:] - lines[who, :2]) * t[:, None]
    i, j = sh.STRtree(sh.linestrings(lines.reshape(-1, 2, 2))).query(sh.points(points), predicate='dwithin', distance=near)
    rank = np.argsort(np.argsort(-size, kind='stable'))
    ok = (rank[j] < rank[who[i]]) & (np.abs((way[who[i]] - way[j] + 90) % 180 - 90) < 3)
    seen = np.zeros(len(points), bool)
    seen[i[ok]] = True
    return lines[np.bincount(who, ~seen) > 0]


def strung(lines):
    """Whole-centimetre lines strung together into as few long ones as go through them, each piece once."""
    whole = np.rint(np.asarray(lines).reshape(-1, 4) * 100).astype(int)
    pieces = {tuple(sorted((tuple(r[:2]), tuple(r[2:])))) for r in whole.tolist() if r[:2] != r[2:]}
    ways = defaultdict(set)
    for p, q in pieces:
        ways[p].add(q)
        ways[q].add(p)
    out = []

    def walk(p):
        path, last = [p], None
        while ways[p]:
            q = max(ways[p], key=lambda q: ((q[0] - p[0]) * last[0] + (q[1] - p[1]) * last[1])
                    / math.hypot(q[0] - p[0], q[1] - p[1]) if last else math.dist(p, q))
            ways[p].discard(q)
            ways[q].discard(p)
            d = math.dist(p, q)
            last = ((q[0] - p[0]) / d, (q[1] - p[1]) / d)
            path.append(q)
            p = q
        return path
    for p in sorted(ways, key=lambda p: (len(ways[p]) % 2 == 0, p)):
        while ways[p]:
            path = walk(p)
            kept = [path[0]]
            for here, after in zip(path[1:], path[2:]):
                a, b = np.subtract(here, kept[-1]), np.subtract(after, here)
                if a[0] * b[1] != a[1] * b[0] or a @ b < 0:
                    kept.append(here)
            out.append([*kept, path[-1]])
    return out


def packed(paths):
    """[[x, z], …] in whole centimetres -> [x0, z0, dx, dz, dx, dz, …]"""
    return [np.concatenate([p[:1], np.diff(p, axis=0)]).ravel().tolist() for p in (np.array(q, int) for q in paths)]


def unpacked(rows):
    return [np.cumsum(np.reshape(r, (-1, 2)), axis=0) for r in rows]


def pieces(paths):
    """Paths as separate lines: x0, z0, x1, z1."""
    return np.concatenate([np.concatenate([p[:-1], p[1:]], 1) for p in map(np.asarray, paths)] or [np.zeros((0, 4))])


def farthest(lines, others, step=0.1):
    """How far the points of `lines` are from `others`, at most."""
    if not len(lines) or not len(others):
        return 0.0 if not len(lines) else math.inf
    points = np.concatenate([np.linspace(r[:2], r[2:], max(2, int(s / step) + 1)) for r, s in zip(lines, length(lines))])
    tree = sh.STRtree(sh.linestrings(np.asarray(others, float).reshape(-1, 2, 2)))
    return float(tree.query_nearest(sh.points(points), return_distance=True, all_matches=False)[1].max())


def apart(lines, others, tolerance, least=0.4, tilt=12, step=0.1, gap=0.25):
    """The stretches of `lines` with nothing in `others` that runs the same way within `tolerance` metres."""
    size = length(lines)
    lines = lines[size > 0.05]
    if not len(lines):
        return lines
    size, way = length(lines), heading(lines)
    count = np.maximum(1, np.ceil(size / step).astype(int))
    who = np.repeat(np.arange(len(lines)), count)
    t = np.concatenate([(np.arange(n) + .5) / n for n in count])
    points = lines[who, :2] + (lines[who, 2:] - lines[who, :2]) * t[:, None]
    others = others[length(others) > 0.03]
    i, j = sh.STRtree(sh.linestrings(others.reshape(-1, 2, 2))).query(sh.points(points), predicate='dwithin', distance=tolerance)
    same = np.abs((way[who[i]] - heading(others)[j] + 90) % 180 - 90) <= tilt
    seen = np.zeros(len(points), bool)
    seen[i[same]] = True
    out = []
    for k in range(len(lines)):
        mine = np.flatnonzero(who == k) if len(lines) < 2 else np.arange(*np.searchsorted(who, [k, k + 1]))
        bare = t[mine][~seen[mine]] * size[k]
        if not len(bare):
            continue
        for run in np.split(bare, np.flatnonzero(np.diff(bare) > gap) + 1):
            lo, hi = run[0] - size[k] / count[k] / 2, run[-1] + size[k] / count[k] / 2
            if hi - lo >= least:
                u = (lines[k, 2:] - lines[k, :2]) / size[k]
                out.append([*(lines[k, :2] + u * lo), *(lines[k, :2] + u * hi)])
    return np.array(out).reshape(-1, 4)
