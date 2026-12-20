"""Check display fills independently of the physical drawing and openings."""
import copy
import json
import unittest
from itertools import combinations

import numpy as np
import shapely as sh

from building_plans import GEOMETRY, PRIVATE, rooms_and_regions
from plan_regions import drawing_regions
from plan_symbols import interpret, shape


def stroke(key, a, b):
    return dict(id=key, type='LINE', pointsMetres=[a, b])


class PlanRegions(unittest.TestCase):
    def test_open_passage_only_separates_colour_fills(self):
        ring = sh.box(0, 0, 4, 4).exterior.coords[:]
        floor = dict(id='test', rooms=[dict(key='a', number='12-102', anchorMetres=[2, 1]),
                                       dict(key='b', number='12-100', anchorMetres=[2, 3])],
                     primitives=[dict(id='outline', type='LWPOLYLINE', pointsMetres=ring),
                                 stroke('A4791', [1, 2], [1, 2.122]),
                                 stroke('A4792', [1.9144, 2], [1.9144, 2.122]),
                                 stroke('left', [0, 2], [1, 2]), stroke('right', [1.9144, 2], [4, 2])])
        self.assertEqual(len(drawing_regions(floor, [])[1]), 1)
        floor['id'] = 'cad-12-1'
        original = copy.deepcopy(floor)
        doors = []
        areas, labelled, evidence = drawing_regions(floor, doors)
        self.assertEqual(len(labelled), 2)
        self.assertEqual(evidence[0]['method'], 'open-passage')
        self.assertEqual(evidence[0]['handles'], ['A4791', 'A4792'])
        self.assertEqual(shape(areas['a']).intersection(shape(areas['b'])).area, 0)
        self.assertEqual((doors, floor), ([], original))
        floor['primitives'][2]['pointsMetres'][0][0] += .01
        with self.assertRaisesRegex(ValueError, 'Review A4791'):
            drawing_regions(floor, [])

    def test_open_ended_corridor_does_not_get_a_cap(self):
        floor = dict(rooms=[dict(key='corridor', number='C', anchorMetres=[2, .5])],
                     primitives=[stroke('top', [0, 1], [4, 1]), stroke('bottom', [0, 0], [4, 0]),
                                 stroke('side', [0, 0], [0, 1])])
        self.assertEqual(drawing_regions(floor, []), ({}, [], []))

    @unittest.skipUnless((PRIVATE / f'geometry-{GEOMETRY}.json').exists(), 'local drawing replay only')
    def test_reviewed_rooms_and_remaining_shared_areas_on_pinned_drawings(self):
        source = json.loads((PRIVATE / f'geometry-{GEOMETRY}.json').read_bytes())
        resolved = set('02-001 02-002 02-009 02-050 02-107 02-150 02-S103 12-100 12-102 '
                       '19-003 19-110 19-204 19-205 19-208 19-211'.split())
        shared = set('02-101 02-102 02-103 02-158A 02-158B 02-158C 02-158D 02-160 02-162 02-164 '
                     '19-001A 19-001B 19-002'.split())
        unresolved = {}
        for floor in source['floors']:
            if floor['id'] not in ('cad-02-0', 'cad-02-1', 'cad-12-1', 'cad-12-2', 'cad-19-0', 'cad-19-1'):
                continue
            original = copy.deepcopy(floor)
            features = interpret(floor)
            self.assertEqual(floor, original)
            labels, fills = rooms_and_regions(floor, features)
            recorded = {n for entry in features['regionEvidence'] for n in entry['rooms']}
            for label in labels:
                number = label['number']
                if number in resolved:
                    self.assertIn(number, recorded)
                    self.assertEqual(label['boundary'], 'single', number)
                    resolved.remove(number)
                if label['boundary'] != 'single':
                    unresolved[number] = label['boundary']
            # Compare the actual triangulated centimetre-grid display,
            # including retained source areas alongside recovered ones.
            polygons = []
            for fill in fills:
                coords = np.reshape(fill['positions'], (-1, 3, 3))[:, :, [0, 2]]
                polygons.append(sh.union_all(sh.polygons(coords)))
            for first, second in combinations(polygons, 2):
                self.assertLess(first.intersection(second).area, 1e-8, floor['id'])
        self.assertFalse(resolved)
        self.assertEqual(unresolved, {'02-010': 'point', **dict.fromkeys(shared, 'shared')})
