"""Compact CAD exteriors in the campus drawing format, in local metres."""
from hashlib import sha256
from pathlib import Path
import gzip
import json
import struct

import numpy as np
import shapely as sh

from surface_depth import resolve_shell_overlaps

page = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'
placement = json.loads((page / 'floor-placement.json').read_text())
source = (page / 'facility-floors.json').read_bytes()
if sha256(source).hexdigest() != placement['facilityFloors']:
    raise ValueError('Check the placement against the new plans.')
plans = {p['id']: p for p in json.loads(source)['floors']}


def envelope(level):
    """Bridge doorway gaps, then trace only the outside of the walls in local metres."""
    plan = plans[level]
    walls = sh.convex_hull(sh.polygons(np.reshape(plan['walls'], (-1, 4, 2)) / 10))
    floor = sh.polygons(np.reshape(plan['fill'], (-1, 3, 2)) / 10)
    area = sh.union_all([*walls, *floor], grid_size=0.01)
    closed = area.buffer(0.8, join_style='mitre').buffer(-0.8, join_style='mitre')
    return sh.Polygon(max(sh.get_parts(closed), key=lambda g: g.area).exterior).simplify(0.24)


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
