"""Compact CAD exteriors in the campus drawing format, in local metres."""
from hashlib import sha256
from pathlib import Path
import gzip
import json
import struct

import numpy as np
import shapely as sh

from facility_rooms import polygon
from surface_depth import resolve_shell_overlaps

page = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'
placement = json.loads((page / 'floor-placement.json').read_text())
if sha256((page / 'facility-floors.json').read_bytes()).hexdigest() != placement['facilityFloors']:
    raise ValueError('Check the placement against the new plans.')
plans = json.loads((page / 'facility-cells.json').read_text())


def envelope(level):
    """Trace only the outside of the walls in local metres, across doorways and past posts, fins and free walls."""
    plan = plans[level]
    area = sh.union_all([polygon([np.array(r) / 1000 for r in shape['rings']]) for shape in plan['floor'] + plan['walls']])
    closed = area.buffer(0.8, join_style='mitre').buffer(-0.8, join_style='mitre')
    filled = sh.union_all([sh.Polygon(p.exterior) for p in sh.get_parts(closed)])
    whole = filled.buffer(-0.45, join_style='mitre').buffer(0.45, join_style='mitre')
    return max(sh.get_parts(whole), key=lambda g: g.area).simplify(0.06)


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def straight(area, jog=0.3, cut=0.85):
    """Give every wall one line and every corner one point.

    The drawings step a wall by some centimetres at a post or a door, and tracing them cuts off some inner corners.
    A step under `jog` metres joins the outer of its two lines, and an edge under `cut` metres askew at a corner goes.
    """
    points = np.array(sh.orient_polygons(area).exterior.coords)[:-1]
    along = np.roll(points, -1, axis=0) - points
    long = np.hypot(*along.T)
    lines = [(p, d / n, n) for p, d, n in zip(points, along, long)]

    def parallel(a, b, degrees):
        return a[1] @ b[1] > np.cos(np.deg2rad(degrees))

    def outer(a, b):
        """The line of the longer one, through the outer of the two."""
        way = max(a, b, key=lambda line: line[2])[1]
        side = np.array([way[1], -way[0]])
        return max(a, b, key=lambda line: line[0] @ side)[0], way, a[2] + b[2]

    def step():
        for i, line in enumerate(lines):
            j, k = (i + 1) % len(lines), (i - 1) % len(lines)
            before, after = lines[k], lines[j]
            offset = abs(cross(line[1], after[0] - line[0]))
            if parallel(line, after, 1.5) and offset < jog:
                lines[i] = outer(line, after)
                del lines[j]
                return True
            if parallel(before, after, 1.5) and abs(cross(before[1], after[0] - before[0])) < jog and (
                line[2] < jog or line[2] < 1.5 and parallel(before, line, 8)
            ):
                lines[i] = outer(before, after)
                for gone in sorted((j, k), reverse=True):
                    del lines[gone]
                return True
            askew = max(abs(line[1] @ before[1]), abs(line[1] @ after[1])) < 0.97
            if line[2] < cut and askew and abs(before[1] @ after[1]) < 0.1:
                if min(abs(line[1] @ before[1]), abs(line[1] @ after[1])) > 0.2:
                    del lines[i]
                    return True
        return False

    while step():
        pass
    corners = []
    for (p, d, _), (q, e, _) in zip(lines, lines[1:] + lines[:1]):
        corners.append(p + d * cross(q - p, e) / cross(d, e))
    return sh.Polygon(np.round(corners, 3))


class Shell:
    def __init__(self, lower):
        self.lower = lower
        self.vertices = {}
        self.walls = []
        self.surfaces = []

    def point(self, p, height, rgb):
        x, z = p
        return self.vertices.setdefault((round(x * 1000), round(height * 1000), round(z * 1000), rgb), len(self.vertices))

    def wall(self, a, b, bottom, ceiling, rgb, target, end_height=None):
        i, j = (self.point(p, bottom, rgb) for p in (a, b))
        k = self.point(a, ceiling, rgb)
        m = self.point(b, end_height if end_height is not None else ceiling, rgb)
        target.extend([i, k, j, j, k, m])

    @staticmethod
    def shade(rgb, light):
        return sum(round((rgb >> s & 255) * light) << s for s in (16, 8, 0))

    def horizontal(self, area, height, colour):
        for triangle in sh.get_parts(sh.constrained_delaunay_triangles(area)):
            self.surfaces.extend(self.point(p, height, colour) for p in triangle.exterior.coords[:-1])

    def band(self, area, bottom, ceiling, above, colour, target=None):
        if target is None:
            target = self.walls
        for ring in sh.get_parts(sh.boundary(sh.orient_polygons(area))):
            coords = np.array(ring.coords)
            for a, b in zip(coords, coords[1:]):
                dx, dz = b - a
                rgb = self.shade(0x92ABB8, 0.94 + 0.12 * (dz - 0.45 * dx) / np.hypot(dx, dz))
                # Keep below-grade wall faces visible from Lower, but let
                # terrain meet the angled lobby at its own higher grade.
                if bottom == 0 and self.lower.boundary.distance(sh.Point((a + b) / 2)) < 0.001:
                    self.wall(a, b, bottom, -0.12, rgb, self.walls)
                    self.wall(a, b, -0.12, ceiling, rgb, self.surfaces)
                else:
                    self.wall(a, b, bottom, ceiling, rgb, target)
        self.horizontal(area.difference(above), ceiling, colour)

    def write(self, name):
        resolve_shell_overlaps(self.vertices, self.walls, self.surfaces)
        indices = self.walls + self.surfaces
        header = struct.pack('<5I', 1, len(self.vertices), len(indices), len(self.walls), len(indices))
        points = np.array(list(self.vertices), dtype='<i4').T.tobytes()
        deltas = np.diff(indices, prepend=0).astype('<i4').tobytes()
        (page / name).write_bytes(gzip.compress(header + points + deltas + b'[]', mtime=0))
