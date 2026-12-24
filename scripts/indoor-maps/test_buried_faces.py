"""Sides that stand inside a wall or a tread showed as dotted lines along it."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

import buried_faces
import plan_fixes
import wall_posts as wp
from floor_tiles import PAGE, decode, public_tiles
from test_split_level import added


def box(x0, z0, x1, z1, low=0, high=610, cap=wp.WALL, side=wp.SIDE):
    """One closed box, as the visitor draws a layer of a wall."""
    patch = wp.Patch()
    patch.cap(sh.box(x0, z0, x1, z1), high, cap)
    patch.side(sh.box(x0, z0, x1, z1).boundary, low, high, side)
    return np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)


def drop(faces, fixed=None):
    patch, hidden = wp.Patch(), set()
    buried_faces.drop(patch, hidden, faces, np.zeros(len(faces), bool) if fixed is None else fixed)
    kept = np.delete(faces, list(hidden), axis=0)
    new = np.array(list(patch.points)).reshape(-1, 4)[patch.indices].reshape(-1, 3, 4)
    return np.concatenate([kept, new])


def upright(faces):
    """The lines of the sides, each once."""
    sides = faces[np.ptp(faces[:, :, 1], axis=1) > 0]
    return sh.union_all([sh.LineString(np.unique(f[:, [0, 2]], axis=0)) for f in sides])


class BuriedFaces(unittest.TestCase):
    def test_only_the_outline_of_two_layers_stays(self):
        faces = drop(np.concatenate([box(0, 0, 4000, 100), box(0, 80, 4000, 300)]))
        outline = sh.box(0, 0, 4000, 300).boundary
        self.assertLess(upright(faces).hausdorff_distance(outline), 1)
        self.assertAlmostEqual(upright(faces).length, outline.length, delta=2)

    def test_cuts_a_side_that_is_partly_inside_another_wall(self):
        faces = drop(np.concatenate([box(0, 0, 4000, 200), box(1000, 100, 1200, 2000)]))
        whole = sh.union_all([sh.box(0, 0, 4000, 200), sh.box(1000, 100, 1200, 2000)])
        lines = upright(faces)
        # What is left inside is the side of the long wall under the other one, cut to its edges.
        self.assertLess(lines.intersection(whole.buffer(-10)).length, 1)
        self.assertGreater(lines.buffer(1).intersection(whole.boundary).length, whole.boundary.length - 30)

    def test_leaves_other_heights_other_colours_and_one_theatre_alone(self):
        low = box(100, 100, 300, 300, high=500)
        tread = box(100, 100, 300, 300, cap=0xbdd5c9, side=0x9fb3a9)
        wall = box(0, 0, 4000, 400)
        for inner in (low, tread):
            faces = np.concatenate([wall, inner])
            self.assertEqual(len(drop(faces)), len(faces))
        faces = np.concatenate([wall, box(100, 100, 300, 300)])
        self.assertEqual(len(drop(faces, np.arange(len(faces)) >= len(wall))), len(faces))
        self.assertLess(len(drop(faces)), len(faces))

    def test_the_floors_have_none_left(self):
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        for level in wp.BASES:
            _, _, faces, origin, _, twins = wp.read(level, tiles[level])
            raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            posts = json.loads(raw[4 + int.from_bytes(raw[:4], 'little'):])['posts']
            omit, hide = (set(np.cumsum(posts[k]).tolist()) for k in ('omit', 'hide'))
            kept = np.array([o // 3 not in omit if o >= 0 else (-1 - o) // 3 not in hide for o in origin])
            kept &= ~wp.one_theatre(tiles[level], origin, twins)
            every = np.concatenate([faces[kept], added(level)]).astype(int)
            left, _ = buried_faces.buried(every, np.ones(len(every), bool))
            self.assertLess(len(left), .002 * len(every), level)


class LevelChange(unittest.TestCase):
    """Between Building 08, 1 m up, and the hall beside stair 08-S101 on Floor 1."""

    @classmethod
    def setUpClass(cls):
        cls.faces = added('1')
        cls.fixes = [f for f in json.loads(plan_fixes.FIXES.read_bytes()) if f['kind'] in ('face', 'door')]

    def test_draws_the_sides_and_the_doorways(self):
        self.assertEqual({f['floor'] for f in self.fixes}, {'1'})
        height = np.ptp(self.faces[:, :, 1], axis=1)
        for fix in self.fixes:
            low, high = -1000 + fix['low'], -1000 + fix['top']
            colour = fix.get('tint', wp.SIDE) if fix['kind'] == 'face' else plan_fixes.JAMB
            mine = self.faces[(height > 0) & (self.faces[:, 0, 3] == colour) & (self.faces[:, :, 1].min(axis=1) == low)
                              & (self.faces[:, :, 1].max(axis=1) == high)]
            line = sh.LineString(np.reshape(fix['rings'][0], (-1, 2)))
            self.assertGreater(line.intersection(upright(mine).buffer(2)).length, .98 * line.length, fix['rings'][0][:2])

    def test_the_door_that_the_directions_use_is_open(self):
        # Route edge door:1948987 goes through the middle of the mark, and no wall stands on it.
        way = sh.LineString([(9740, -57900), (11640, -57440)])
        mark = plan_fixes.shape(next(f for f in self.fixes if f['kind'] == 'door'))
        self.assertLess(way.intersection(mark).centroid.distance(mark.centroid), 60)
        tops = self.faces[(np.ptp(self.faces[:, :, 1], axis=1) == 0) & (self.faces[:, 0, 3] == wp.WALL)
                          & (self.faces[:, 0, 1] == 610)]
        self.assertFalse(wp.plan(tops).intersects(way.buffer(300)))


class DoorFrames(unittest.TestCase):
    def test_every_frame_on_floor_1_starts_above_the_cut(self):
        shell = decode(gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes()))[0].astype(int)
        frames = wp.door_frames(shell)
        self.assertEqual(len(frames), 11)
        walls = json.loads((PAGE / wp.SHELL).read_text())
        gone = set(np.cumsum(walls['omit']).tolist())
        drawn = {tuple(w) for w in walls['walls']}
        for (*ends, top), members in frames.items():
            self.assertTrue(gone.issuperset(members))
            # The door itself stays in the outside view, 9 mm shorter.
            self.assertIn((*ends, wp.FRAME_FOOT, top, wp.RAIL), drawn)


if __name__ == '__main__':
    unittest.main()
