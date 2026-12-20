"""Offline checks for the two Lower court stairs and adjoining wall returns."""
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
        entries = sh.union_all([sh.box(a, b, c, d) for a, b, c, d, h in self.details['flights'] if h == 20])
        for outer, inner, jamb, end in [(-720, -693, -719, -722), (471, 445, 470, 474)]:
            self.assertTrue(doors.covers(sh.LineString([(outer, 43), (outer, 53)])))
            self.assertTrue(entries.covers(sh.box(inner, 43, jamb, 53)))
            self.assertEqual(sh.box(end, 43, inner, 53).intersection(self.walls).area, 0)
            self.assertTrue(self.walls.covers(sh.box(jamb, 86, end, 97)))

    def test_runs_landings_and_central_wall_cover_each_bay(self):
        blocks = self.details['flights']
        flights = sh.union_all([sh.box(a, b, c, d) for a, b, c, d, _ in blocks])
        self.assertEqual(flights.area, sum((c - a) * (d - b) for a, b, c, d, _ in blocks))
        self.assertEqual(flights.intersection(self.walls).area, 0)
        self.assertEqual(flights.intersection(sh.union_all(list(outlines(self.details)))).area, 0)
        legacy = sh.union_all(sh.polygons(np.reshape(self.details['stairs'], (-1, 3, 2))))
        self.assertFalse(legacy.intersects(flights))
        self.assertEqual(len(self.plan['treads']) - len(self.details['treads']), 2 * 10 * 4)
        for x0, x1, inside, outside in [(-719, -693, -700, -715), (445, 470, 451, 465)]:
            self.assertTrue(flights.union(self.walls).covers(sh.box(x0, 42, x1, 97)))
            for x, start, end in [(inside, 30, 300), (outside, 600, 330)]:
                run = sorted((z, h) for a, z, b, _, h in blocks if a < x < b and 54 <= z < 86)
                self.assertEqual([h for _, h in run], np.linspace(start, end, 10).tolist())
            landing, = [r for r in blocks if r[0] == x0 and r[2] == x1 and r[1] == 86]
            self.assertEqual(landing, [x0, 86, x1, 97, 300])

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
