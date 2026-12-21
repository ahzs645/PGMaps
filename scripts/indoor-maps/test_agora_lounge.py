"""Check the two 07-217 approaches in the public cutaway."""
import json
import unittest

import numpy as np
import shapely as sh

from floor_details import slab_top


class AgoraLounge(unittest.TestCase):
    def test_double_doors_clear_the_wall_and_the_divider(self):
        from test_floor_build import FloorBuild, PAGE

        build = FloorBuild()
        self.addCleanup(build.doCleanups)
        build.setUp()
        faces = build.combined_cutaway('1', -1000)
        window = sh.box(4000, 54200, 18000, 76800)
        wall = slab_top(faces[faces[:, 0, 3] == 0xdeded9], 610).intersection(window)
        doors = slab_top(faces[faces[:, 0, 3] == 0x83b9eb], 610).intersection(window)
        self.assertEqual(len(sh.get_parts(doors)), 2)
        self.assertEqual(wall.intersection(doors).area, 0)
        entries = json.loads((PAGE / 'approaches.json').read_bytes())['candidates']
        lounge = {e['room']: e for e in entries if e.get('indoorRoom') == '07-217'}
        centres = {'07-217 north': (7171, 58192), '07-217 south': (11358, 72576)}
        self.assertEqual(lounge.keys(), centres.keys())
        for key, entry in lounge.items():
            points = [[entry['x'], entry['z']], *entry['via'][:entry['sill']]]
            approach = np.array(points) * 1000
            sill = sh.Point(approach[-1])
            self.assertLess(sill.distance(sh.Point(centres[key])), 1)
            self.assertTrue(doors.contains(sill))
            self.assertGreater(sill.distance(wall), 930)
            self.assertGreater(sh.LineString(approach).distance(wall), 550)
        # All seven boxed columns and the back of the central divider.
        for xy in [(6660, 55740), (8050, 60530), (13420, 58980), (14820, 63770),
                   (16210, 68570), (10870, 70120), (12240, 74920), (8770, 65520)]:
            self.assertTrue(wall.contains(sh.Point(xy)), xy)
