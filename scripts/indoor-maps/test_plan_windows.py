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
        new = {self.key(row) for row in map(plan_windows.measured, self.plan['in']) if row}
        self.assertFalse(new - self.spans)
        self.assertFalse(({tuple(row) for row in self.plan['out']} - new) & self.spans)
        self.assertEqual(plan_windows.replace(self.mesh, self.plan), self.mesh)

    def test_the_measured_rows_are_in_the_exterior(self):
        self.assertEqual(plan_windows.heights(self.mesh), {'out': [], 'in': []})
        for walls, rows in plan_windows.ROWS:
            new = {row for row in rows.values() if row}
            self.assertFalse({sill for sill, _ in new} & set(rows))
            found = set()
            for a, b in walls:
                wall = sh.LineString(1000 * np.array([a, b])).buffer(1600, cap_style='flat')
                found |= {span[4:] for span in self.spans if wall.contains(sh.LineString([span[:2], span[2:4]]).centroid)}
            self.assertFalse(new - found)

    def test_only_the_side_of_a_wall_that_faces_out_is_moved(self):
        (a, b), rows = plan_windows.ROWS[0][0][0], plan_windows.ROWS[0][1]
        sill, (low, high) = next(iter(rows.items()))
        ends = [round(1000 * v) for v in (*a, *b)]
        self.assertEqual(plan_windows.measured([*ends, sill, 6775, 0]), [*ends, low, high, 0])
        back = [*ends[2:], *ends[:2], sill, 6775, 0]
        self.assertIs(plan_windows.measured(back), back)

    def test_no_window_overlaps_another_on_its_wall(self):
        rows = [row for row in map(plan_windows.measured, self.plan['in']) if row]
        lines = [sh.LineString([row[:2], row[2:4]]) for row in rows]
        tree = sh.STRtree(lines)
        for i, row in enumerate(rows):
            for j in tree.query(lines[i].buffer(100, cap_style='flat'), predicate='intersects'):
                other = rows[j]
                if j <= i or min(row[5], other[5]) - max(row[4], other[4]) < 50:
                    continue
                shared = lines[i].buffer(100, cap_style='flat').intersection(lines[j]).length
                self.assertLess(shared, 110, (row, other))

    def test_the_courtyard_walls_of_04_and_05_have_the_measured_rows(self):
        for start, end, rows in (
                ((28000, 18200), (58000, 26600), {(5045, 7035): 1, (9060, 11065): 5, (13040, 15060): 5}),
                ((-9000, 38000), (-19680, 1540), {(10480, 12080): 12, (15060, 17310): 30})):
            wall = sh.LineString([start, end]).buffer(700)
            found = [span[4:] for span in self.spans if wall.contains(sh.LineString([span[:2], span[2:4]]))]
            self.assertEqual({row: found.count(row) for row in rows}, rows)

    def test_a_missing_window_is_reported(self):
        plan = dict(self.plan, out=[self.key(self.plan['in'][0]), [0, 0, 1, 1, 0, 1]])
        with self.assertRaisesRegex(ValueError, '1 windows'):
            plan_windows.replace(self.mesh, plan)


class PlanWalls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixes = json.loads(plan_fixes.FIXES.read_bytes())
        cls.tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))

    def drawn(self, level):
        """The floor's triangles as the map draws them."""
        _, meta, faces, origin, _, _ = wp.read(level, self.tiles[level])
        raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
        posts = json.loads(raw[4 + int.from_bytes(raw[:4], 'little'):])['posts']
        omit, hide = (set(np.cumsum(posts[k]).tolist()) for k in ('omit', 'hide'))
        kept = np.array([o // 3 not in omit if o >= 0 else (-1 - o) // 3 not in hide for o in origin])
        points = np.stack([np.cumsum(c) for c in posts['points']], 1)
        return np.concatenate([faces[kept], points[np.cumsum(posts['indices'])].reshape(-1, 3, 4)])

    def test_walls_the_plan_does_not_have_are_gone(self):
        for level in wp.BASES:
            gone = [f for f in self.fixes if f['floor'] == level and f['kind'] == 'gone']
            if not gone:
                continue
            faces = self.drawn(level)
            flat = (np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.WALL)
            # A reviewed wall can stand where the wrong one was, such as the fireplace in 07-217.
            again = [f for f in self.fixes if f['floor'] == level and f['kind'] == 'wall']
            for fix in gone:
                top = faces[flat & (faces[:, 0, 1] == wp.BASES[level] + fix['top'])]
                walls = wp.union([plan_fixes.shape(f) for f in again if f['top'] == fix['top']])
                left = sh.intersection(sh.polygons(top[:, :, [0, 2]].astype(float)), wp.less(plan_fixes.shape(fix), walls.buffer(5)))
                self.assertLess(sh.area(left).sum(), 4000, (level, fix['rings'][0][:2]))

    def test_no_wall_lies_under_the_floor_it_stands_on(self):
        """Buildings 07, 08 and 10 lie 1 or 2 m over the zero of Floor 1. Walls entered at that zero did not show there."""
        for level in wp.BASES:
            faces = self.drawn(level)
            paint = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & ~np.isin(faces[:, 0, 3], (wp.WALL, 0x557e8c))]
            tree = sh.STRtree(sh.polygons(paint[:, :, [0, 2]].astype(float)))
            walls = self.standing(faces)
            for fix in self.fixes:
                if fix['floor'] != level or fix['kind'] != 'wall' or fix['low'] < 0:
                    continue
                top, at = wp.BASES[level] + fix['top'], plan_fixes.shape(fix).representative_point()
                over = paint[tree.query(at, 'intersects')][:, 0, 1]
                over = over[(over > top) & (over <= top + 2000)]
                if len(over) and not any(y > over.max() and w.intersects(at) for y, w in walls.items()):
                    self.fail((level, fix['low'], fix['rings'][0][:2], over.max()))

    def standing(self, faces):
        """What the walls cover, by the height of their tops."""
        top = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.WALL)]
        return {int(y): wp.plan(top[top[:, 0, 1] == y]) for y in np.unique(top[:, 0, 1])}

    def test_the_walls_and_doorways_of_the_plan_stay(self):
        """The drawing itself is private and not needed for this. Metres in the map's own plan."""
        walls = {
            'B': [(37.2, -75.25)],  # 09-139 and 09-140
            '1': [(0, -166.85), (22.35, -166.95), (-18.5, -14.15), (-15.6, 57.6), (-14.9, 59.9), (-1.6, -93.3), (66.8, 93.2)],
            '2': [(0, -166.85), (22.35, -166.95), (-22.3, -47.5), (-20.3, -41)],  # washrooms of 10, and 04-206 to the bay beside it
            '3': [(0, -166.85), (22.35, -166.95), (-21.38, 131.05)],  # the last is the pier at the door of 06-348
            '4': [(0, -166.85), (22.35, -166.95), (56.8, 114.4)],
        }
        doorways = {
            'B': [(58.98, -83.85), (63.38, -80.88), (45.22, -159.33)],  # 09-118, 09-115 and 10-B504
            '1': [(-15.2, 58.8), (-21.2, 2), (1.5, -160.9)],  # 07-228, 04-127, and no wall in 10-1310
            '2': [(-3.16, -65), (3.57, 107.8), (57.95, 128.65), (43.1, 133.3)],  # 08-211, 06-204, the corridor of 03, 03-1056A
            '3': [(49.85, 17.47), (59.47, 136.81), (-42.4, 120.8)],  # stair 05-S301, 03-2026 and 06-394
            '4': [(7.43, -66.13), (-30.83, -27.8), (-37.4, -56.05), (-25.4, -27.95)],  # 08-437, 04-420, and two walls too many in 04
        }
        for level in wp.BASES:
            solid = wp.union(list(self.standing(self.drawn(level)).values()))
            for places, there in ((walls[level], True), (doorways[level], False)):
                for x, z in places:
                    self.assertEqual(solid.intersects(sh.Point(1000 * x, 1000 * z)), there, (level, x, z))
        count = {kind: sum(f['kind'] == kind for f in self.fixes) for kind in ('wall', 'floor', 'gone')}
        self.assertGreaterEqual(count['wall'], 608)
        self.assertGreaterEqual(count['floor'], 472)
        self.assertGreaterEqual(count['gone'], 96)

    def test_an_opening_has_no_floor(self):
        fixes = [f for f in self.fixes if f['kind'] == 'open']
        self.assertEqual(len(fixes), 1)  # over stair 07-236, behind the window by the table
        for fix in fixes:
            faces, slab, hole = self.drawn(fix['floor']), wp.BASES[fix['floor']] + fix['low'], plan_fixes.shape(fix)
            floor = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (abs(faces[:, 0, 1] - slab) < 60)]
            areas = sh.polygons(floor[:, :, [0, 2]].astype(float))
            self.assertLess(sh.area(sh.intersection(areas, hole.buffer(-5))).max(), 1)
            # And the hallway goes on up to its edge.
            south = sh.LineString(np.reshape(fix['rings'][0], (-1, 2))[1:3]).buffer(60, cap_style='flat')
            self.assertGreater(wp.both(wp.plan(floor), south).area, .45 * south.area)

    def test_the_rooms_behind_the_round_front_of_06_reach_it(self):
        # Each of these places lay outside the older model's wall, in the gap before the glass.
        faces = self.drawn('3')
        plates = faces[(np.ptp(faces[:, :, 1], axis=1) < 5) & (faces[:, 0, 3] == 0xf7f7f5)]
        floor = wp.union(list(sh.polygons(plates[:, :, [0, 2]].astype(float))))
        fix = next(f for f in reversed(self.fixes) if f['kind'] == 'floor' and f['floor'] == '3' and f.get('tint') == 0xf7f7f5)
        self.assertGreater(wp.both(floor, plan_fixes.shape(fix)).area, .99 * plan_fixes.shape(fix).area)

    def test_a_glazed_screen_replaces_the_wall_and_rail_on_its_line(self):
        screens = [f for f in self.fixes if f['kind'] == 'screen']
        # Round the tops of the two stairs beside the theatre, the two emergency doors of 07, and the folding screen of 06.
        self.assertEqual([f['floor'] for f in screens].count('1'), 2)
        self.assertEqual(len(screens), 5)
        for fix in screens:
            faces, base = self.drawn(fix['floor']), wp.BASES[fix['floor']]
            area = lambda rings: wp.union([sh.Polygon(np.reshape(r, (-1, 2))) for r in rings])
            glass, posts, strip = area(fix['glass']), area(fix['posts']), plan_fixes.shape(fix)
            self.assertLess(wp.both(glass, posts).area, 3000)
            # Glass and posts make one line, with no way through.
            self.assertEqual(len(wp.parts(wp.union([glass, posts]).buffer(5))), 1)
            flat = (np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 1] == base + fix['top'])
            tops = {k: wp.plan(faces[flat & (faces[:, 0, 3] == k)]) for k in (wp.WALL, plan_fixes.GLASS)}
            self.assertGreater(wp.both(tops[plan_fixes.GLASS], glass).area, .99 * glass.area)
            self.assertGreaterEqual(wp.both(tops[wp.WALL], posts).area, .99 * posts.area)
            self.assertLess(wp.less(wp.both(tops[wp.WALL], strip), posts.buffer(5)).area, 4000)
            # No side of the old wall is left standing between the posts.
            side = faces[(np.ptp(faces[:, :, 1], axis=1) > 0) & (faces[:, 0, 3] == wp.SIDE)
                         & (faces[:, :, 1].min(axis=1) >= base + fix['low'])]
            between = strip.buffer(6).difference(wp.union([posts.buffer(30), glass.buffer(30)]))
            between = between.difference(sh.LineString([(-4450, 112830), (-4640, 112740)]).buffer(60))  # the door's jamb
            if fix['floor'] == '1':  # the wall goes on beside each door, so its two cut ends show
                a, b, c, d = np.reshape(fix['rings'][0], (-1, 2))
                between = between.difference(sh.MultiLineString([[b, c], [d, a]]).buffer(10))
            left = sh.intersection(sh.linestrings(side[:, :, [0, 2]].astype(float)), between)
            self.assertLess(sh.length(left).max(), 60)
            # The guard rail is gone from the strip and nothing blocks the door beside it.
            rail = np.isin(faces[:, 0, 3], (plan_fixes.BAR, plan_fixes.POST)) & (faces[:, :, 1].min(axis=1) >= base + fix['low'])
            self.assertFalse(strip.contains(sh.points(faces[rail][:, :, [0, 2]].mean(axis=1).astype(float))).any())
            door = sh.LineString([(-4010, 111880), (-4465, 112720)]).buffer(60, cap_style='flat')
            self.assertEqual(wp.both(wp.union([glass, posts]), door).area, 0)


if __name__ == '__main__':
    unittest.main()
