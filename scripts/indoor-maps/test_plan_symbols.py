"""Synthetic plan evidence plus optional replay of a private, pinned archive."""
import copy
import json
import math
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import shapely as sh

from building_plans import PRIVATE, DISPLAY, GEOMETRY, display_lines, display_walls, rebuild
from plan_doors import aperture, open_walls
from plan_symbols import paired_walls, read_symbols, wall_corners


def line(key, a, b):
    return dict(type='LINE', id=key, sourceHandle=key, pointsMetres=[a, b])


def swing(key, x, width):
    closed = [x+width, 0]
    tip = [x, abs(width)]
    return [dict(type='ARC', id=key, sourceHandle=key, centreMetres=[x, 0], radiusMetres=abs(width),
                 sweepRadians=math.pi/2, pointsMetres=[closed, tip]),
            line(key+'-leaf', [x, -.15], tip)]


def wall(x, y, u, v):
    return dict(ringsMetres=[list(sh.box(x, y, u, v).exterior.coords)], widthMetres=v-y,
                axisMetres=[[x, (y+v)/2], [u, (y+v)/2]])


class Symbols(unittest.TestCase):
    def setUp(self):
        self.floor = dict(stairs=[], stairAreas=[], wallCandidates=[], doors=[], unresolvedDoorArcHandles=['a'],
                          primitives=[*swing('a', 0, .9), line('jamb', [.9, 0], [.9, -.15])])

    def test_single_removes_only_the_leaf_and_preserves_the_jamb(self):
        original = copy.deepcopy(self.floor)
        doors, review = read_symbols(self.floor)
        self.assertEqual((len(doors), review), (1, []))
        self.assertEqual(doors[0]['span'], [[0, 0], [.9, 0]])
        strokes = list(display_lines(self.floor, dict(doors=doors)))
        self.assertEqual(len(strokes), 2)
        self.assertIn([[0, -.15], [0, 0]], strokes)
        self.assertEqual(self.floor, original)

    def test_mirrored_pair_recovers_one_opening(self):
        self.floor['primitives'][2:] = swing('b', 1.8, -.9)
        self.floor['unresolvedDoorArcHandles'].append('b')
        doors, review = read_symbols(self.floor)
        self.assertEqual((len(doors), review), (1, []))
        self.assertEqual(doors[0]['span'], [[0, 0], [1.8, 0]])

    def test_continuous_wall_missing_jamb_and_isolated_arc_remain_for_review(self):
        self.floor['wallCandidates'] = [wall(-1, -.1, 1, 0)]
        self.assertEqual(read_symbols(self.floor), ([], ['a']))
        self.floor['wallCandidates'] = []
        for _ in range(2):
            self.floor['primitives'].pop()
            self.assertEqual(read_symbols(self.floor), ([], ['a']))

    def test_only_a_confirmed_cut_trims_the_named_outlines_and_the_solid(self):
        self.floor['primitives'].extend([line('in', [-1, 0], [2, 0]), line('out', [-1, -.15], [2, -.15]),
                                         line('adjacent', [-1, .08], [2, .08])])
        doors, _ = read_symbols(self.floor)
        door, = doors
        door.update(cutWall=True, trimLines=['in', 'out'],
                    limits=[[[0, 0], [.9, 0]], [[0, -.15], [.9, -.15]]])
        wall = sh.box(-1, -.15, 2, 0)
        self.assertEqual(open_walls([wall], doors), [wall])
        door['method'] = 'confirmed-swing'
        self.assertTrue(sh.union_all(open_walls([wall], doors)).equals(wall.difference(aperture(door))))
        strokes = sh.union_all([sh.LineString(s) for s in display_lines(self.floor, dict(doors=doors))])
        for y in (0, -.15):
            for x in (-.1, 1):
                self.assertTrue(strokes.covers(sh.Point(x, y)))
            self.assertGreater(strokes.distance(sh.Point(.45, y)), .05)
        self.assertTrue(strokes.covers(sh.Point(.45, .08)))
        with self.assertRaisesRegex(ValueError, 'confirmed opening'):
            open_walls([sh.box(-1, -.15, -.1, 0)], doors)

    @unittest.skipUnless((PRIVATE / f'geometry-{GEOMETRY}.json').exists(), 'local drawing replay only')
    def test_reviewed_openings_use_each_swing_once_and_keep_the_source(self):
        source = json.loads((PRIVATE / f'geometry-{GEOMETRY}.json').read_bytes())
        counts = {'cad-02-0': 16, 'cad-02-1': 24, 'cad-12-1': 4,
                  'cad-12-2': 3, 'cad-19-0': 3, 'cad-19-1': 22}
        for floor in source['floors']:
            if floor['id'] not in counts:
                continue
            original = copy.deepcopy(floor)
            doors, review = read_symbols(floor)
            self.assertEqual((len(doors), review), (counts.pop(floor['id']), []))
            arcs = [h for d in doors for h in d['arcs']]
            self.assertEqual(len(arcs), len(set(arcs)))
            self.assertLessEqual(set(floor['unresolvedDoorArcHandles']), set(arcs))
            walls = list(paired_walls(floor))
            corners = [sh.Polygon(ring) for ring in wall_corners(floor, doors)]
            mesh = sh.union_all(display_walls(open_walls(walls + corners, doors)))
            for door in doors:
                # Allow small overlaps of a drawn jamb and a rounded span.
                span = sh.set_precision(sh.LineString(door['span']), .01)
                self.assertLess(span.intersection(mesh).length, .03, door['arcs'])
            if floor['id'] == 'cad-12-1':
                confirmed, = [d for d in doors if d.get('cutWall')]
                self.assertEqual(confirmed['arcs'], ['A468D'])
                gap = aperture(confirmed).buffer(-.001)
                outlines = [sh.LineString(s) for s in display_lines(floor, dict(doors=doors))]
                self.assertFalse(any(s.intersects(gap) for s in outlines))
                self.assertTrue(sh.union_all(walls).covers(gap))
                self.assertFalse(sh.union_all(open_walls(walls, doors)).intersects(gap))
            self.assertEqual(floor, original)
        self.assertFalse(counts)

    def test_corner_needs_both_drawn_edges_and_no_opening(self):
        self.floor.update(wallCandidates=[wall(0, .2, .2, 1), wall(.2, 0, 1, .2)],
                          primitives=[line('x', [0, 0], [1, 0]), line('y', [0, 0], [0, 1])])
        self.assertEqual(len(list(wall_corners(self.floor, []))), 1)
        self.assertFalse(list(wall_corners(self.floor, [dict(span=[[.1, 0], [.1, .9]])])))
        self.floor['primitives'].pop()
        self.assertFalse(list(wall_corners(self.floor, [])))

    def test_repeated_treads_are_not_wall_faces(self):
        self.floor.update(wallCandidates=[wall(0, 0, 1, .28), wall(0, .28, 1, .4), wall(2, 0, 3, .28)],
                          stairs=[dict(ringsMetres=[list(sh.box(0, 0, 1, 2).exterior.coords)],
                                       medianSpacingMetres=.28, treads=[dict(pointsMetres=[[0, 0], [1, 0]])])])
        self.assertEqual(len(list(paired_walls(self.floor))), 2)

    @unittest.skipUnless((PRIVATE / f'geometry-{GEOMETRY}.json').exists(), 'local drawing replay only')
    def test_rebuild_from_saved_features_without_recognition(self):
        with tempfile.TemporaryDirectory() as temp, patch('building_plans.interpret', side_effect=AssertionError):
            source = Path(temp) / f'geometry-{GEOMETRY}.json'
            for file in [source, source.parent / 'building-features.json']:
                shutil.copyfile(PRIVATE / file.name, file)
            result = source.parent / 'display.bin'
            rebuild(source, result)
            self.assertEqual(result.read_bytes(), DISPLAY.read_bytes())
            self.assertEqual((source.parent / 'building-details.json').read_bytes(),
                             (PRIVATE / 'building-details.json').read_bytes())
            with self.assertRaises(ValueError):
                rebuild(source, source)
            self.assertEqual(json.loads(source.read_bytes())['format'], 'openindoormaps-cad-geometry')
