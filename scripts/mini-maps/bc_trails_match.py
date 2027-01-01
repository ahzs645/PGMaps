"""Conservative, direction-independent matching of whole lines in BC Albers metres."""

import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np
import shapely


@dataclass
class PathRecord:
    fid: int
    layer: str
    source: str
    sid: str
    name: str
    line: object
    props: dict
    detail: dict
    region: str
    priority: int


def name_key(name):
    # Keep qualifiers such as upper, west, winter, etc. Generic names alone
    # never count as evidence that two paths represent the same trail.
    name = unicodedata.normalize("NFKD", name.casefold())
    name = "".join(c for c in name if not unicodedata.combining(c))
    name = re.sub(
        r"\b(trail|trails|path|route|the|unnamed|unknown|connector|fsr|road|rd)\b", "", name
    )
    return re.sub(r"[^a-z0-9]", "", name)


def sample(line, count):
    coords = shapely.get_coordinates(line)
    steps = np.hypot(*np.diff(coords, axis=0).T)
    positions = np.r_[0, steps.cumsum()]
    at = np.linspace(0, positions[-1], count)
    return shapely.points(*(np.interp(at, positions, col) for col in coords.T))


def offsets(a, b):
    # Sample all parts independently. Never interpolate between disconnected paths.
    points = np.concatenate(
        [sample(part, max(9, int(np.ceil(part.length / 10)) + 1)) for part in shapely.get_parts(a)]
    )
    return shapely.distance(points, b)


def compare(a, b):
    """Return evidence for a pair, keeping intersecting paths and unique extensions."""
    if shapely.equals(a.line, b.line):
        return "identical", 1.0, 1.0, 0.0, 0.0
    if min(a.line.length, b.line.length) < 12:
        return None
    da = offsets(a.line, b.line)
    db = offsets(b.line, a.line)
    cover_a, cover_b = (float(np.mean(d <= 12)) for d in (da, db))
    if max(cover_a, cover_b) < 0.50:
        return None
    median = max(float(np.median(d)) for d in (da, db))
    worst = max(float(d.max()) for d in (da, db))
    ratio = min(a.line.length, b.line.length) / max(a.line.length, b.line.length)
    one = shapely.get_num_geometries(a.line) == shapely.get_num_geometries(b.line) == 1
    same = bool(name_key(a.name) and name_key(a.name) == name_key(b.name))
    # Either direction, both endpoints. Loops can start at different vertices.
    ends = min(max(da[0], da[-1]), max(db[0], db[-1]))
    if one:
        x, y = shapely.get_coordinates(a.line)[[0, -1]], shapely.get_coordinates(b.line)[[0, -1]]
        ends = min(np.linalg.norm(x - c, axis=1).max() for c in (y, y[::-1]))
        if shapely.is_closed(a.line) and shapely.is_closed(b.line):
            ends = worst
    verdict = "review"
    touches = min(da.min(), db.min()) <= 1
    if one and ratio >= 0.94 and worst <= 4 and median <= 1.5 and ends <= 3 and touches:
        verdict = "same trace"
    elif (
        one
        and ratio >= 0.91
        and worst <= 10
        and median <= 2.5
        and ends <= 10
        and touches
        and min(a.line.length, b.line.length) >= 60
    ):
        verdict = "aligned trace"
    elif (
        one
        and same
        and touches
        and ratio >= 0.89
        and worst <= 12
        and median <= 5
        and ends <= 10
        and min(a.line.length, b.line.length) >= 60
    ):
        verdict = "same named path"
    elif one and b.line.length >= a.line.length and a.line.length >= 60:
        # Only suppress a shorter record when the whole of it lies on the
        # retained alignment. Do not trim or join partially matching paths.
        if touches and da.max() <= 2 and np.median(da) <= 0.65:
            verdict = "contained trace"
        elif same and touches and da.max() <= 7 and np.median(da) <= 2.5:
            verdict = "contained named path"
    return verdict, cover_a, cover_b, median, worst


def candidates(records):
    # Broad phase: bounding boxes and evenly spaced probes avoid quadratic
    # whole-line comparisons at dense junctions and on long CanVec paths.
    lines = np.array([r.line for r in records], dtype=object)
    boxes = shapely.bounds(lines)
    simple = shapely.simplify(lines, 1.0, preserve_topology=False)
    tree = shapely.STRtree(lines)
    for start in range(0, len(lines), 500):
        x = boxes[start : start + 500]
        a, b = tree.query(shapely.box(x[:, 0] - 15, x[:, 1] - 15, x[:, 2] + 15, x[:, 3] + 15))
        a += start
        mask = a > b
        a, b = a[mask], b[mask]
        if not len(a):
            continue
        # Test the shorter line against the longer. For mixed or multipart
        # records use full projected length in the final comparison.
        short = shapely.length(lines[a]) <= shapely.length(lines[b])
        ii = np.where(short, a, b)
        jj = np.where(short, b, a)
        probes = np.zeros(len(a), dtype=int)
        for fraction in (0.1, 0.3, 0.5, 0.7, 0.9):
            pt = shapely.line_interpolate_point(simple[ii], fraction, normalized=True)
            probes += shapely.dwithin(pt, simple[jj], 15)
        for i, j in zip(a[probes >= 3], b[probes >= 3]):
            yield int(i), int(j)


def deduplicate(records):
    # A removed line can never serve as the survivor of a later comparison.
    rows = sorted(records, key=lambda r: (r.priority, -r.line.length, r.fid))
    duplicates = {}
    audit = []
    groups = defaultdict(list)
    for i, j in candidates(rows):
        groups[i].append(j)
    print("Possible pairs after spatial screening:", sum(map(len, groups.values())), flush=True)
    for i in sorted(groups):
        a = rows[i]
        options = []
        for j in sorted(groups[i]):
            b = rows[j]
            if b.fid in duplicates:
                continue
            match = compare(a, b)
            if not match:
                continue
            reason, ca, cb, median, worst = match
            if (reason != "identical" and a.source == "offline") or (
                a.source == "bc_data" and b.layer == "restricted"
            ):
                reason = "review"
            if reason == "review":
                audit.append((a, b, reason, ca, cb, median, worst))
            else:
                options.append((a, b, reason, ca, cb, median, worst))
        if options:
            best = min(
                options,
                key=lambda pair: (
                    pair[2] != "identical",
                    pair[1].priority,
                    -pair[4],
                    pair[5],
                    pair[1].fid,
                ),
            )
            duplicates[a.fid] = best[1]
            audit.append(best)
    print("Overlap checks:", Counter(p[2] for p in audit), flush=True)
    return duplicates, audit


def alternatives(audit, duplicates, visible):
    """Pick reversible, close government alternatives only against a visible survivor."""
    result = {}
    pairs = sorted(
        (
            p
            for p in audit
            if p[2] == "review"
            and p[0].fid not in duplicates
            and p[0].source == "bc_data"
            and p[0].layer in visible
            and p[1].layer in visible
            and p[3] >= 0.95
            and p[0].line.length >= 25
        ),
        key=lambda p: (
            p[0].priority,
            -p[0].line.length,
            p[0].fid,
            p[1].priority,
            -p[3],
            p[5],
            p[1].fid,
        ),
    )
    for a, b, *_ in pairs:
        if a.fid in result or b.fid in result:
            continue
        d = offsets(a.line, b.line)
        same = bool(name_key(a.name) and name_key(a.name) == name_key(b.name))
        # Small municipal sections need a much tighter fit. Long alignments
        # may wander several metres between surveys, even under different names.
        if d.min() > 1.5:
            continue
        median = np.median(d)
        short = d.max() <= 4 and median <= 2.5
        close = (
            a.line.length >= 60
            and median <= (7 if same else 4.5)
            and d.max() <= 20
            and np.quantile(d, 0.95) <= 10
        )
        long = (
            a.line.length >= 120
            and median <= 8
            and d.max() <= 15
            and np.quantile(d, 0.95) <= 12
            and np.count_nonzero(d <= 3) >= 2
        )
        if short or close or long:
            result[a.fid] = b
    return result
