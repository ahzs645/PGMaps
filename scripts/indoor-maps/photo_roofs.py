"""Roof heights measured in photographs and, on 10, by LiDAR, for the parts the Revit storeys set too low.

The model spaces every storey 3 m apart, which leaves 04 and 05 metres short
and draws the sloped roof of the Dining Hall as one flat block. The heights
come from the rooflines in 46 aligned photographs of the Agora court
on 21 December 2026. No photograph shows 10, so its two roof heights are the
median LiDAR return over the model's roof. The footprints stay the model's own,
and LiDAR gives no shape and no other number (docs/indoor-maps.md).

Heights are millimetres above Floor 1, plan coordinates visitor metres.
"""
import numpy as np
import shapely as sh

HALL = 7400
GRID = 0.001

# A point in each block, and the measured height of each of its flat roofs.
RAISED = {
    '03': ((70, 160), {13400: 17100}),
    '04': ((-29, -20), {13400: 19200}),
    '05': ((36, -7), {13400: 17000, 10400: 13200, 7400: 9200}),
    '08': ((5, -92), {13400: 18500}),
    '10': ((10, -165), {13400: 17600}),  # LiDAR
}
# Upper blocks measured on their own. Elsewhere they keep the model's 3.6 m above the roof.
UPPER = {'10': 22150}
FLOORS = (4400, 7400, 10400)

# The Dining Hall roof has four facets around the tower, each a step above the
# last. Three points on each: both ends of the eave and the end at the tower.
# The far end of the fourth eave is out of sight. It carries on at the rise
# of the second and third, 0.086 m per metre.
FACETS = [
    [(47.67, 66.42, 3190), (54.03, 64.58, 3790), (51.17, 77.72, 5800)],
    [(53.54, 63.27, 4490), (60.76, 63.86, 5080), (52.38, 77.45, 7850)],
    [(60.78, 62.50, 5760), (68.57, 66.61, 6550), (53.57, 77.12, 9640)],
    [(68.91, 65.26, 7290), (73.60, 75.60, 8270), (54.76, 77.42, 11550)],
]
# The corners of the outline where one facet ends and the next begins.
CORNERS = [(50.85, 78.71), (53.38, 66.89), (60.10, 66.61), (67.24, 69.33), (69.81, 76.69)]
# A point inside the stone tower. The model has its own roof there, 1 m low.
TOWER = (51.87, 81.80)

# One shade off the storey walls. The cutaways pick the shell's own walls out
# by colour, and must not take a raised wall for part of a lower floor.
UPPER_WALL = 0x758c9d


def block(area, point):
    """The part of a roof plan that holds a point."""
    parts = [p for p in sh.get_parts(area) if p.contains(sh.Point(point))]
    if len(parts) != 1:
        raise ValueError(f'No single roof at {point}. Check it against the model.')
    return parts[0]


def raised_roofs(bands):
    """Each flat roof to lift, with its height in the model and in the photographs."""
    for name, (point, heights) in RAISED.items():
        for height, measured in heights.items():
            # Glazing covers the openings in the slab, so it counts as part of the roof.
            outline = sh.Polygon(block(sh.union_all(bands[height], grid_size=GRID), point).exterior)
            yield name, outline, height, measured


def storeys(bands):
    """Move an opening with its floor, from the model's 3 m storeys to the real ones.

    The photographs show the window rows of 04 and 05 evenly spaced between the
    deck and the roof, each the model's own height above its floor.
    """
    blocks = {}
    for name, outline, height, measured in raised_roofs(bands):
        area, top = blocks.get(name, (sh.Polygon(), 0))
        blocks[name] = sh.union_all([area, outline]), measured if height == 13400 else top

    def move(centre, sill, head):
        for area, top in blocks.values():
            if area.distance(sh.Point(centre)) < 0.6 and FLOORS[0] <= sill < 13400:
                scale = (top - FLOORS[0]) / (13400 - FLOORS[0])
                floor = max(f for f in FLOORS if f <= sill)
                up = round((floor - FLOORS[0]) * (scale - 1))
                # Glazing that runs past the next floor stretches with it.
                above = max(f for f in FLOORS if f < head)
                return sill + up, head + round((above - FLOORS[0]) * (scale - 1))
        return sill, head

    return move


def roof_rise(bands, area, upper=False):
    """Skylights and penthouses go up with the roof they stand on."""
    for name, outline, height, measured in raised_roofs(bands):
        if height == 13400 and area.intersection(outline).area > 0.5 * area.area:
            return UPPER[name] - 17000 if upper and name in UPPER else measured - height
    return 0


class DiningHall:
    """The sloped facets, cut from the flat roof the model puts over them."""

    def __init__(self, roof, towers):
        outline = block(roof, (60, 78))
        tower = block(towers, TOWER)
        nodes = np.array(outline.exterior.coords)
        corners = [nodes[np.linalg.norm(nodes - c, axis=1).argmin()] for c in CORNERS]
        if max(np.linalg.norm(a - b) for a, b in zip(corners, CORNERS)) > 0.15:
            raise ValueError('The Dining Hall outline has moved. Measure its roof again.')
        cuts = [outline.exterior, tower.exterior, *(sh.LineString([TOWER, c]) for c in corners)]
        # One noded drawing, so neighbours share every vertex.
        lines = sh.union_all(cuts, grid_size=GRID)
        angles = [self.bearing(c) for c in corners]
        facets = [[] for _ in FACETS]
        for part in sh.get_parts(sh.polygonize(list(sh.get_parts(lines)))):
            centre = part.representative_point()
            if not outline.contains(centre) or tower.contains(centre):
                continue
            turn = self.bearing((centre.x, centre.y))
            for low, high, facet in zip(angles, angles[1:], facets):
                if low < turn < high:
                    facet.append(part)
        self.tower = tower
        self.facets = [max(sh.get_parts(sh.union_all(parts)), key=sh.area) for parts in facets]
        self.area = sh.union_all(self.facets)
        self.hall = sh.difference(outline, self.area, grid_size=GRID)
        self.planes = []
        for points in FACETS:
            p = np.array(points, dtype=float)
            self.planes.append(np.linalg.solve(np.column_stack([p[:, :2], np.ones(3)]), p[:, 2]))

    @staticmethod
    def bearing(p):
        """The turn around the tower, from the west side to the east."""
        return np.arctan2(p[1] - TOWER[1], p[0] - TOWER[0]) % (2 * np.pi)

    def height(self, i, p):
        return round(float(self.planes[i] @ [p[0], p[1], 1]))

    def eave(self, p):
        """The roof over a point on the outside wall, or None beyond the facets."""
        distance, i = min((facet.distance(sh.Point(p)), i) for i, facet in enumerate(self.facets))
        return self.height(i, p) if distance < 0.5 else None

    def clear(self, area):
        """A floor plan without the facets, or the scraps outside their walls."""
        rest = sh.difference(area, self.area, grid_size=GRID)
        # The Floor 1 plan runs up to half a metre past the slab above it.
        fringe = sh.difference(self.area.buffer(0.7, join_style='mitre'),
                               self.hall.buffer(0.1, join_style='mitre'), grid_size=GRID)
        parts = sh.get_parts(sh.difference(rest, fringe, grid_size=GRID))
        return sh.union_all([p for p in parts if p.area > 2 or p.distance(self.area) > 0.3], grid_size=GRID)

    def tops(self):
        """Yield each facet in triangles, with a height at every corner."""
        for i, facet in enumerate(self.facets):
            for face in sh.get_parts(sh.constrained_delaunay_triangles(facet)):
                yield [(p, self.height(i, p)) for p in face.exterior.coords[:-1]]

    def walls(self):
        """Yield (a, b, bottoms, tops, outside) for every upright face.

        An inside wall only shows where a facet stands above its neighbour.
        """
        for k, facet in enumerate(self.facets):
            ring = np.array(sh.orient_polygons(facet).exterior.coords)
            for a, b in zip(ring, ring[1:]):
                middle = sh.Point((a + b) / 2)
                if self.tower.exterior.distance(middle) < 2 * GRID:
                    continue
                tops = [self.height(k, p) for p in (a, b)]
                other = [i for i, f in enumerate(self.facets) if i != k and f.distance(middle) < 2 * GRID]
                if other:
                    lows = [self.height(other[0], p) for p in (a, b)]
                    if sum(tops) > sum(lows):
                        yield a, b, lows, tops, False
                elif self.hall.distance(middle) < 2 * GRID:
                    yield a, b, [HALL] * 2, tops, False
                else:
                    yield a, b, [0, 0], tops, True
