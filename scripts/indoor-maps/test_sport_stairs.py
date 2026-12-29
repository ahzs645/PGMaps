"""Offline checks for the visitor plans, their stair openings and landings."""
import json
import unittest

import numpy as np
import shapely as sh

from facility_mesh import page, plans
from facility_rooms import polygon

drawings = {p['id']: p for p in json.loads((page / 'facility-floors.json').read_bytes())['floors']}


def shapes(details, name):
    """In the decimetres of the older plans."""
    return [polygon([np.array(r) / 100 for r in shape['rings']]) for shape in details[name]]


class SportStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.details = plans['14-1']
        cls.walls = sh.union_all(shapes(cls.details, 'walls'))
        cls.doors = sh.linestrings(np.reshape(cls.details['doors'], (-1, 2, 2)) / 100)

    def test_wall_returns_leave_all_doorways_open(self):
        self.assertLess(sh.length(self.walls.intersection(self.doors)).max(), 1)
        for x, z in [(443, 39), (443, 69), (443, 145), (-692, 69), (-692, 145)]:
            self.assertTrue(self.walls.contains(sh.Point(x, z)))
        for x, z in [(446, 27), (445, 48), (-693, 26), (-693, 48), (-693, 112)]:
            self.assertFalse(self.walls.intersects(sh.Point(x, z)))

    def test_door_pairs_share_the_entry_landing_and_far_wall_stays_closed(self):
        entries = sh.union_all([sh.Polygon(np.reshape(q, (4, 2)) / 100)
                                for h, *q in self.details['steps']['tops'] if h == 0])
        for inner, jamb in [(-693, -719), (445, 470)]:
            self.assertTrue(entries.covers(sh.box(inner, 43, jamb, 53)))
        # The door outside is opposite the inner one at the field house, and at the turn by the gymnasium.
        self.assertLess(sh.distance(self.doors, sh.Point(-720, 48)).min(), 2)
        self.assertTrue(self.walls.covers(sh.box(-721, 60, -720, 97)))
        self.assertTrue(self.walls.covers(sh.box(471, 43, 473, 80)))

    def test_runs_landings_and_central_wall_cover_each_bay(self):
        tops = [(h, sh.Polygon(np.reshape(q, (4, 2)) / 100))
                for h, *q in self.details['steps']['tops'] if abs(q[0]) > 40000]
        flights = sh.union_all([p for _, p in tops])
        self.assertEqual(flights.area, sum(p.area for _, p in tops))
        # The treads go up to the walls, and a few centimetres into some.
        self.assertTrue(flights.intersection(self.walls).buffer(-.35).is_empty)
        self.assertEqual(flights.intersection(sh.union_all(shapes(self.details, 'cells'))).area, 0)
        for x0, x1, right, left in [(-719, -693, -700, -715), (445, 470, 465, 451)]:
            # Between the two runs there is only the well with its rails, and the stub of a wall.
            missing = sh.box(x0, 42, x1, 97).difference(flights.union(self.walls))
            self.assertLess(missing.difference(sh.box(-708, 54, -704, 86).union(sh.box(456, 54, 460, 86))).area, .1)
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
        levels = {level: p['steps'] for level, p in plans.items()}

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
        for level, data in plans.items():
            steps = data['steps']
            floor = sh.union_all([polygon(shape['rings']) for shape in data['floor']])
            tops = sh.polygons(np.array(steps['tops'])[:, 1:].reshape((-1, 4, 2)))
            heights = np.array(steps['tops'])[:, 0]
            self.assertGreater(len(set(heights)), 5, level)
            # Include every original tread symbol, even where it appears
            # on one plan only. The outermost splayed centre mark on Main
            # lies 203 mm beyond the matching run on the Upper grid.
            marks = sh.linestrings(np.reshape(drawings[level]['treads'], (-1, 2, 2)) * 100)
            self.assertLess(sh.distance(sh.centroid(marks), sh.union_all(tops)).max(), 250, level)
            self.assertFalse(sh.is_ccw(sh.get_exterior_ring(tops)).any(), level)
            self.assertLess(sh.intersection(floor, sh.union_all(tops[heights <= 0])).area, 2000, level)
            self.assertEqual(sh.union_all(tops).area, sh.area(tops).sum(), level)
            sides = sh.union_all(sh.linestrings(np.array(steps['sides'])[:, 2:].reshape((-1, 2, 2))))
            self.assertEqual(sh.union_all(tops[heights != 0]).boundary.difference(sides).length, 0, level)

    def test_rooms_go_up_to_the_columns(self):
        for level, points in [
            ('14-1', [(441, 69), (441, 145), (-690, 69), (185, 369), (-668, 369)]),
            ('14-3', [(430, 370), (348, 370), (-668, 370)]),
            ('11-1', [(-42, 9), (-42, 82), (95, 9), (95, 82)]),
        ]:
            areas = shapes(plans[level], 'cells') + shapes(plans[level], 'walls')
            for position in points:
                self.assertEqual(sum(p.contains(sh.Point(position)) for p in areas), 1, (level, position))


if __name__ == '__main__':
    unittest.main()
