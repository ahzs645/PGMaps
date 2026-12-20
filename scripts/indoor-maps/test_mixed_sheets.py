"""Checks for the two unregistered CAD layouts in the private review."""
import json
from math import pi
import os
from pathlib import Path
import unittest

from review_map import drawing_panels, mixed_sheets, sheet_line


class MixedSheets(unittest.TestCase):
    def setUp(self):
        # Both headings lie nearer the left panel. The leftmost one is the
        # better match there. Room numbers deliberately contradict the titles.
        self.entities = {
            'E1A247': dict(text_value='LEVEL 2', ins_pt=[2500, -1000]),
            'E1A244': dict(text_value='LEVEL 3', ins_pt=[6900, -1000]),
        }
        self.panel = dict(buildingCode='10', sourceHandles=[], rooms=[
            dict(number='10-3000', anchor=[2500, 2500]),
            dict(number='10-2000', anchor=[12500, 2500]),
        ])
        for x in (0, 10000):
            points = [[x, 0], [x, 5000], [x+5000, 5000], [x+5000, 0], [x, 0]]
            for a, b in zip(points, points[1:]):
                key = str(len(self.entities))
                self.entities[key] = dict(entity='LINE', start=a, end=b)
                self.panel['sourceHandles'].append(key)

    def test_curve_uses_its_object_axes_and_wraps_through_zero(self):
        arc = dict(entity='ARC', center=[-12000, 3000, 0], radius=800, extrusion=[0, 0, -1],
                   start_angle=1.5*pi, end_angle=0)
        points = sheet_line(arc)
        self.assertAlmostEqual(points[0][0], 12000)
        self.assertAlmostEqual(points[0][1], 2200)
        self.assertAlmostEqual(points[-1][0], 11200)
        self.assertAlmostEqual(points[-1][1], 3000)
        self.assertAlmostEqual(sheet_line(dict(arc, extrusion=[0, 0, 1]))[-1][0], -11200)
        with self.assertRaisesRegex(ValueError, 'tilted'):
            sheet_line(dict(arc, extrusion=[0, 1, 0]))

    def test_assigns_each_title_once_and_retains_detached_strokes(self):
        self.entities['mark'] = dict(entity='LINE', start=[16000, 2000], end=[16000, 2200])
        self.panel['sourceHandles'].append('mark')
        result = list(drawing_panels(self.panel, self.entities))
        self.assertEqual([(level, group[0]['number'], len(lines)) for level, group, lines in result],
                         [('2', '10-3000', 4), ('3', '10-2000', 5)])

    def test_rejects_title_changes_ties_and_unplaced_tags(self):
        self.entities['E1A244']['text_value'] = 'LEVEL 4'
        with self.assertRaisesRegex(ValueError, 'drawing title'):
            list(drawing_panels(self.panel, self.entities))
        self.entities['E1A244'].update(text_value='LEVEL 3', ins_pt=[2500, -1000])
        with self.assertRaisesRegex(ValueError, 'Ambiguous'):
            list(drawing_panels(self.panel, self.entities))
        self.entities['E1A244']['ins_pt'] = [12500, -1000]
        self.panel['rooms'][0]['anchor'] = [7500, 2000]
        with self.assertRaisesRegex(ValueError, '10-3000'):
            list(drawing_panels(self.panel, self.entities))

    @unittest.skipUnless(os.getenv('UNBC_CAD_ANALYSIS') and os.getenv('UNBC_CAD_DRAWINGS'),
                         'Requires private DWGs and intake.')
    def test_original_panels(self):
        source = json.loads((Path(os.environ['UNBC_CAD_ANALYSIS']) / 'intake.json').read_bytes())
        result = list(mixed_sheets(source['pendingPanels'], Path(os.environ['UNBC_CAD_DRAWINGS'])))
        self.assertEqual(len(result), 4)
        groups = {(p['buildingCode'], p['level']): {r['number'] for r in p['rooms']} for p, _ in result}
        self.assertEqual(groups[('07', 'B')], {f'07-00{i}' for i in range(1, 5)})
        self.assertEqual(groups[('07', '2')], {f'07-27{i}' for i in range(1, 10)}
                         | {f'07-35{i}' for i in (0, 1, 2, 4, 5)} | {f'07-S20{i}' for i in range(1, 5)})
        self.assertEqual(groups[('10', '2')], {f'10-230{i}' for i in (0, 3, 4, 6)})
        self.assertEqual(groups[('10', '3')], {f'10-330{i}' for i in (0, 2, 4, 8)})
        self.assertEqual(sum(v['lines'].count('M') for _, v in result),
                         sum(len(p['sourceHandles']) for p in source['pendingPanels']))
