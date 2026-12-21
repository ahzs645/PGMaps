"""Offline checks for the visitor plans, their stair openings and landings."""
import unittest

import numpy as np
import shapely as sh

from facility_mesh import plans
from facility_rooms import room_cells


def walls(values):
    return sh.union_all(sh.polygons(np.reshape(values, (-1, 4, 2))))


def outlines(details):
    for cell in details['cells']:
        outer, *holes = [np.reshape(r, (-1, 2)) / 100 for r in cell['rings']]
        yield sh.Polygon(outer, holes)


class SportStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = plans['14-1']
        cls.details = room_cells(cls.plan)
        source = np.reshape(cls.plan['walls'], (-1, 8))
        kept = np.delete(source, cls.details['omitWalls'], axis=0).ravel().tolist()
        cls.walls = walls(kept + cls.details['walls'])

    def test_wall_returns_leave_all_doorways_open(self):
        doors = sh.linestrings(np.reshape(self.plan['doors'], (-1, 2, 2)))
        self.assertEqual(walls(self.details['walls']).intersection(sh.union_all(doors)).length, 0)
        for x, z in [(443, 39), (443, 69), (443, 145), (-692, 69), (-692, 145)]:
            self.assertTrue(self.walls.contains(sh.Point(x, z)))
        for x, z in [(446, 27), (445, 48), (-693, 26), (-693, 48), (-693, 112)]:
            self.assertFalse(self.walls.intersects(sh.Point(x, z)))

    def test_door_pairs_share_the_entry_landing_and_far_wall_stays_closed(self):
        doors = sh.union_all(sh.linestrings(np.reshape(self.details['doors'], (-1, 2, 2))))
        entries = sh.union_all([sh.Polygon(np.reshape(q, (4, 2)) / 100)
                                for h, *q in self.details['steps']['tops'] if h == 0])
        for outer, inner, jamb, end in [(-720, -693, -719, -722), (471, 445, 470, 474)]:
            self.assertTrue(doors.covers(sh.LineString([(outer, 43), (outer, 53)])))
            self.assertTrue(entries.covers(sh.box(inner, 43, jamb, 53)))
            self.assertEqual(sh.box(end, 43, inner, 53).intersection(self.walls).area, 0)
            self.assertTrue(self.walls.covers(sh.box(jamb, 86, end, 97)))

    def test_runs_landings_and_central_wall_cover_each_bay(self):
        tops = [(h, sh.Polygon(np.reshape(q, (4, 2)) / 100))
                for h, *q in self.details['steps']['tops'] if abs(q[0]) > 40000]
        flights = sh.union_all([p for _, p in tops])
        self.assertEqual(flights.area, sum(p.area for _, p in tops))
        self.assertEqual(flights.intersection(self.walls).area, 0)
        self.assertEqual(flights.intersection(sh.union_all(list(outlines(self.details)))).area, 0)
        for x0, x1, right, left in [(-719, -693, -700, -715), (445, 470, 465, 451)]:
            self.assertTrue(flights.union(self.walls).covers(sh.box(x0, 42, x1, 97)))
            for x, first, last in [(right, 267, 2667), (left, 5333, 2934)]:
                heights = [h for _, h in sorted((p.centroid.y, h) for h, p in tops
                           if p.bounds[0] < x < p.bounds[2] and 54 < p.centroid.y < 86)]
                self.assertEqual(len(heights), 10)
                self.assertEqual((heights[0], heights[-1]), (first, last))
            self.assertIn((2667, sh.box(x0, 86, x1, 97)), [(h, sh.box(*p.bounds)) for h, p in tops])

    def test_every_flight_connects_across_the_two_cutaways(self):
        # (lower level, upper level, plan witness in dm, height over lower)
        witnesses = [
            ('11-1', '11-2', -38, -155, 1500),  # lab landing
            ('14-1', '14-2', -135, 410, 1200),  # west
            ('14-1', '14-2', -10, -245, 2000),  # north
            ('14-2', '14-3', -50, -240, 2000),
            ('14-2', '14-3', -25, 395, 2000),  # centre
            ('14-1', '14-3', -714, 62.5, 4800),  # court returns
            ('14-1', '14-3', 451, 62.5, 4800),
        ]
        levels = {level: room_cells(p)['steps'] for level, p in plans.items()}

        def height(level, x, z):
            values = {h for h, *q in levels[level]['tops']
                      if sh.Polygon(np.reshape(q, (4, 2))).covers(sh.Point(x * 100, z * 100))}
            self.assertEqual(len(values), 1, (level, x, z))
            return values.pop()

        for low, high, x, z, expected in witnesses:
            self.assertEqual(height(low, x, z), expected, (low, high))
            self.assertEqual(height(high, x, z) + 4000 * (int(high[-1]) - int(low[-1])), expected)
        # The return from Lower at the central stairs starts at the
        # landing edge, below the outgoing flight at the same x and z.
        self.assertEqual(height('14-1', -20, 406), 1600)
        self.assertEqual(height('14-2', -15, 406) + 4000, 1600)
        for z in (-160, 310):
            self.assertEqual(height('14-2', 115, z), 1620)

    def test_descents_are_open_and_every_well_has_closed_sides(self):
        for level, plan in plans.items():
            data = room_cells(plan)
            steps = data['steps']
            slab = np.delete(np.reshape(plan['fill'], (-1, 3, 2)), steps['omit'], axis=0)
            floor = sh.union_all([*sh.polygons(slab * 100),
                                  *sh.polygons(np.reshape(steps['fill'] + data['passages'], (-1, 3, 2)))])
            tops = sh.polygons(np.array(steps['tops'])[:, 1:].reshape((-1, 4, 2)))
            heights = np.array(steps['tops'])[:, 0]
            self.assertGreater(len(set(heights)), 5, level)
            # Include every original tread symbol, even where it appears
            # on one plan only. The outermost splayed centre mark on Main
            # lies 203 mm beyond the matching run on the Upper grid.
            marks = sh.linestrings(np.reshape(plan['treads'], (-1, 2, 2)) * 100)
            self.assertLess(sh.distance(sh.centroid(marks), sh.union_all(tops)).max(), 250, level)
            self.assertFalse(sh.is_ccw(sh.get_exterior_ring(tops)).any(), level)
            self.assertEqual(sh.intersection(floor, sh.union_all(tops[heights <= 0])).area, 0, level)
            self.assertEqual(sh.union_all(tops).area, sh.area(tops).sum(), level)
            sides = sh.union_all(sh.linestrings(np.array(steps['sides'])[:, 2:].reshape((-1, 2, 2))))
            self.assertEqual(sh.union_all(tops[heights != 0]).boundary.difference(sides).length, 0, level)

    def test_reviewed_posts_have_straight_room_edges(self):
        for level, points in [
            ('14-1', [(441, 69), (441, 145), (-690, 69), (185, 369), (-668, 369)]),
            ('14-3', [(430, 370), (348, 370), (-668, 370)]),
            ('11-1', [(-42, 9), (-42, 82), (95, 9), (95, 82)]),
        ]:
            cells = list(outlines(room_cells(plans[level])))
            for position in points:
                self.assertEqual(sum(p.contains(sh.Point(position)) for p in cells), 1, (level, position))


if __name__ == '__main__':
    unittest.main()
