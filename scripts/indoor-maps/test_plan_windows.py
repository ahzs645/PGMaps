"""The outside windows and inside walls set from the campus floor plan."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

import plan_fixes
import plan_windows
import wall_posts as wp
from floor_tiles import PAGE, decode, public_tiles


class PlanWindows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mesh = gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes())
        cls.plan = json.loads(plan_windows.PLAN.read_bytes())
        faces = decode(cls.mesh)[0]
        frames = np.flatnonzero((faces[:-1, 0, 3] == plan_windows.FRAME) & (faces[1:, 0, 3] == plan_windows.FRAME))
        cls.spans = {plan_windows.span(faces[i:i + 2]) for i in frames}

    def key(self, row):
        a, b = sorted([tuple(row[:2]), tuple(row[2:4])])
        return (*a, *b, *row[4:6])

    def test_the_exterior_has_the_windows_of_the_plan_and_none_it_replaced(self):
        new = {self.key(row) for row in self.plan['in']}
        self.assertFalse(new - self.spans)
        self.assertFalse(({tuple(row) for row in self.plan['out']} - new) & self.spans)
        self.assertEqual(plan_windows.replace(self.mesh, self.plan), self.mesh)

    def test_no_window_overlaps_another_on_its_wall(self):
        lines = [sh.LineString([row[:2], row[2:4]]) for row in self.plan['in']]
        tree = sh.STRtree(lines)
        for i, row in enumerate(self.plan['in']):
            for j in tree.query(lines[i].buffer(100, cap_style='flat'), predicate='intersects'):
                other = self.plan['in'][j]
                if j <= i or min(row[5], other[5]) - max(row[4], other[4]) < 50:
                    continue
                shared = lines[i].buffer(100, cap_style='flat').intersection(lines[j]).length
                self.assertLess(shared, 110, (row, other))

    def test_a_missing_window_is_reported(self):
        plan = dict(self.plan, out=[self.key(self.plan['in'][0]), [0, 0, 1, 1, 0, 1]])
        with self.assertRaisesRegex(ValueError, '1 windows'):
            plan_windows.replace(self.mesh, plan)


class PlanWalls(unittest.TestCase):
    def test_walls_the_plan_does_not_have_are_gone(self):
        fixes = json.loads(plan_fixes.FIXES.read_bytes())
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        for level in wp.BASES:
            gone = [f for f in fixes if f['floor'] == level and f['kind'] == 'gone']
            if not gone:
                continue
            _, meta, faces, origin, _, _ = wp.read(level, tiles[level])
            raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            posts = json.loads(raw[4 + int.from_bytes(raw[:4], 'little'):])['posts']
            omit, hide = (set(np.cumsum(posts[k]).tolist()) for k in ('omit', 'hide'))
            kept = np.array([o // 3 not in omit if o >= 0 else (-1 - o) // 3 not in hide for o in origin])
            points = np.stack([np.cumsum(c) for c in posts['points']], 1)
            faces = np.concatenate([faces[kept], points[np.cumsum(posts['indices'])].reshape(-1, 3, 4)])
            flat = (np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.WALL)
            for fix in gone:
                top = faces[flat & (faces[:, 0, 1] == wp.BASES[level] + fix['top'])]
                left = sh.intersection(sh.polygons(top[:, :, [0, 2]].astype(float)), plan_fixes.shape(fix))
                self.assertLess(sh.area(left).sum(), 4000, (level, fix['rings'][0][:2]))


if __name__ == '__main__':
    unittest.main()
