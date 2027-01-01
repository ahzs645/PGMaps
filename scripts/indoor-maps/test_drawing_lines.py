"""Sorting and packing the line work of a floor plan, on a made-up room. Nothing here is from the campus drawing."""
import math
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import shapely as sh

import compact_drawing
import drawing_lines as dl


def ring(x0, z0, x1, z1):
    c = [(x0, z0), (x1, z0), (x1, z1), (x0, z1), (x0, z0)]
    return [[*a, *b] for a, b in zip(c, c[1:])]


# A room of 6 by 4 m with walls 0.2 m thick, and a door 0.9 m wide in its south side.
WALLS = [[0, 0, 6, 0], [6, 0, 6, 4], [0, 0, 0, 4], [.2, .2, 5.8, .2], [5.8, .2, 5.8, 3.8], [.2, .2, .2, 3.8],
         [0, 4, 2, 4], [.2, 3.8, 2, 3.8], [2, 3.8, 2, 4], [2.9, 4, 6, 4], [2.9, 3.8, 5.8, 3.8], [2.9, 3.8, 2.9, 4]]
LEAF = [[2, 3.8, 2, 2.9]]
SWING = [2, 3.8, .9, 90, 2, 2.9, 2.9, 3.8]
PANE = ring(3, .08, 4.5, .12)
PIER = ring(4, 2, 4.4, 2.4)
STEPS = [[7, z, 8.5, z] for z in np.arange(0, 1.8, .3)]


class DrawingLines(unittest.TestCase):
    def setUp(self):
        self.lines = np.array(WALLS + LEAF + PANE + PIER + STEPS, float)
        self.kinds, self.arcs, self.doors = dl.sort_out(self.lines, np.array([SWING, [1, 1, .2, 360, 1.2, 1, 1.2, 1]], float))

    def test_each_part_of_the_room_gets_its_layer(self):
        ends = np.cumsum([len(WALLS), len(LEAF), len(PANE), len(PIER), len(STEPS)])
        for kind, some in zip(('walls', 'doors', 'windows', 'columns', 'stairs'), np.split(self.kinds, ends[:-1])):
            self.assertEqual(set(some), {kind})
        self.assertEqual(self.arcs.tolist(), ['doors', 'columns'])

    def test_a_door_has_its_hinge_where_it_shuts_and_its_open_tip(self):
        np.testing.assert_allclose(self.doors, [[2, 3.8, 2.9, 3.8, 2, 2.9]])

    def test_a_swing_of_short_pieces_is_an_arc_again(self):
        a = np.linspace(-math.pi / 2, 0, 9)
        p = np.stack([2 + .9 * np.cos(a), 3.8 + .9 * np.sin(a)], 1)
        arcs, used = dl.bent(np.concatenate([p[:-1], p[1:]], 1))
        self.assertEqual(len(used), 8)
        np.testing.assert_allclose(arcs[0][:3], [2, 3.8, .9], atol=.01)
        self.assertAlmostEqual(arcs[0][3], 90, delta=.5)
        points = dl.round_off(np.array(SWING, float), (2 + .9 * math.sqrt(.5), 3.8 - .9 * math.sqrt(.5)))
        self.assertLess(len(points), 9)
        line = sh.LineString(points)
        for t in np.linspace(-math.pi / 2, 0, 40):
            self.assertLessEqual(line.distance(sh.Point(2 + .9 * math.cos(t), 3.8 + .9 * math.sin(t))), dl.SAG + 1e-9)

    def test_a_door_can_have_a_straight_line_for_its_swing(self):
        doors, used = dl.straight_swings(np.array([[0, 0, 0, 1], [0, 1, 1, 0], [-2, 0, 0, 0], [1, 0, 3, 0]], float))
        np.testing.assert_allclose(doors, [[0, 0, 1, 0, 0, 1]])
        self.assertEqual(used, {0, 1})

    def test_doubles_go_and_pieces_join(self):
        lines = np.array([[0, 0, 2, 0], [2, 0, 5, 0], [1, .001, 3, .001], [5, 0, 0, 0], [0, 1, 5, 1]], float)
        self.assertEqual(sorted(dl.length(dl.one_of_each(lines)).round(2)), [5, 5])

    def test_packing_moves_no_wall_by_more_than_a_centimetre(self):
        rng = np.random.default_rng(4)
        turn, away = math.radians(16.23), rng.uniform(-90, 90, 2)
        r = np.array([[math.cos(turn), -math.sin(turn)], [math.sin(turn), math.cos(turn)]])
        lines = ((np.array(WALLS, float).reshape(-1, 2) @ r.T) + away).reshape(-1, 4)
        rows = dl.packed(dl.strung(dl.one_of_each(lines)))
        self.assertTrue(all(isinstance(v, int) for row in rows for v in row))
        back = dl.pieces(dl.unpacked(rows)) / 100
        self.assertLess(max(dl.farthest(lines, back), dl.farthest(back, lines)), .01)

    def test_a_closed_outline_returns_to_its_start(self):
        rows = dl.packed(dl.strung(np.array(ring(1, 1, 3, 2), float)))
        self.assertEqual(len(rows), 1)
        self.assertEqual(np.reshape(rows[0], (-1, 2))[1:].sum(axis=0).tolist(), [0, 0])

    def test_only_what_lies_apart_is_a_difference(self):
        wall = np.array([[0, 0, 4, 0]], float)
        self.assertEqual(len(dl.apart(wall, np.array([[0, .15, 4, .15]]), .2)), 0)
        np.testing.assert_allclose(dl.apart(wall, np.array([[0, 0, 2.5, 0], [3, -1, 3, 1]], float), .2), [[2.7, 0, 4, 0]], atol=.06)

    def test_a_floor_file_has_the_agreed_shape(self):
        lines = {k: self.lines[self.kinds == k].tolist() for k in dl.LAYERS}
        sheet = dict(lines=lines, doors=[dict(hinge=[2, 3.8], latch=[2.9, 3.8], tip=[2, 2.9])], rooms=[['A-1', 3, 2, 'left out']],
                     fit=dict(id='A', rmsCm=1, matched=1))
        ours = sh.union_all([sh.box(0, 0, 6, 4).difference(sh.box(.2, .2, 5.8, 3.8)), sh.box(3, .2, 3.1, 3.8)])
        out, moved = compact_drawing.compact('1', [sheet, sheet], ours, sh.box(3, .08, 4.5, .12), np.zeros((0, 4)))
        self.assertEqual(list(out), ['version', 'floor', 'unit', 'toleranceCm', 'buildings', 'layers', 'rooms', 'differences'])
        self.assertEqual(out['rooms'], [[300, 200, 'A-1']])
        self.assertLess(moved, 1)
        # Our wall across the doorway shows on both sides, as a door there and a wall here. The extra wall is the map's only.
        drawn = [dl.unpacked([row])[0].tolist() for row in out['differences']['drawing']]
        self.assertTrue(any([200, 380] in points and [290, 380] in points for points in drawn))
        x = [v for row in out['differences']['model'] for v in dl.unpacked([row])[0][:, 0]]
        self.assertTrue(x and max(x) >= 300 and all(195 <= v <= 315 for v in x))

    def test_it_does_not_write_into_a_checkout(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / '.git').mkdir()
            with mock.patch('sys.argv', ['compact_drawing.py', folder, f'{folder}/out']), mock.patch('sys.stderr'), self.assertRaises(SystemExit):
                compact_drawing.main()
            self.assertFalse((Path(folder) / 'out').exists())


if __name__ == '__main__':
    unittest.main()
