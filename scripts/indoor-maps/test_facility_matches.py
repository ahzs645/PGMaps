"""Private review links require unique, registered drawing evidence."""
import copy
import json
import re
import unittest

import shapely as sh

from review_map import (FACILITY_LABELS, GEOMETRY, PRIVATE, SOURCE, drawing_references,
                        area_path, drawing_area, facility_matches, outline_proposals, reference_match)


def rendered_area(d):
    loops = [[[float(n) for n in pair.split(',')] for pair in ring.split()]
             for ring in re.findall('M([^Z]+)Z', d)]
    return sh.Polygon(loops[0], loops[1:])


class FacilityMatches(unittest.TestCase):
    def setUp(self):
        self.floor = dict(wallCandidates=[dict(ringsMetres=[[[0, 0], [3, 0], [3, -2], [0, -2]]])],
                          rooms=[dict(number='14-226', anchorMetres=[1, -1])])
        self.plan = dict(walls=[10, 10, 40, 10, 40, 30, 10, 30])
        self.cell = dict(use='fitness', number='14-STUDIO', rings=[[1000, 1000, 4000, 1000, 4000, 3000, 1000, 3000]])

    def hits(self, *cells):
        return dict(facility_matches(self.floor, self.plan, dict(cells=cells)))

    def test_registered_label_must_be_alone_and_in_one_area(self):
        self.assertEqual(set(self.hits(self.cell)), {'14-226'})
        self.assertFalse(self.hits(self.cell, self.cell))
        self.assertFalse(self.hits(dict(self.cell, number='14-206')))
        self.assertFalse(self.hits(dict(self.cell, use='walkway')))
        self.floor['rooms'].append(dict(number='14-228', anchorMetres=[2, -1]))
        self.assertFalse(self.hits(self.cell))
        self.floor['rooms'] = [dict(number='14-208', anchorMetres=[1, -1])]
        self.assertFalse(self.hits(dict(self.cell, number='14-206')))
        self.assertEqual(set(self.hits(dict(self.cell, number='14-208'))), {'14-208'})
        self.assertEqual(set(self.hits(dict(self.cell, number=None))), {'14-208'})
        self.floor['rooms'][0]['anchorMetres'] = [.04, -1]
        self.assertFalse(self.hits(dict(self.cell, number=None)))

    def test_changed_registration_is_rejected(self):
        self.plan['walls'][0] += 2
        with self.assertRaisesRegex(ValueError, 'Unregistered'):
            self.hits(self.cell)

    def test_drawing_precision_preserves_label_and_holes(self):
        outer = sh.box(0, 0, 3, 4).exterior.coords[:]
        hole = sh.box(1, 1, 2, 2).exterior.coords[:]
        region = dict(ringsMetres=[outer, hole])
        face = rendered_area(area_path(drawing_area(region, [.5, .5])))
        self.assertEqual(face.area, 11)
        self.assertFalse(face.contains(sh.Point(1.5, -1.5)))
        with self.assertRaises(ValueError):
            drawing_area(region, [1.5, 1.5])

    def test_exact_tag_can_resolve_repeats_and_combined_records_but_keeps_conflicts(self):
        for label, target, status in [('06-S204', '06-S204', 'matched'), ('05-166A', '05-166', 'matched'),
                                       ('09-292-2', '09-292', 'matched'), ('10-1042', '10-1046', 'review')]:
            record = dict(key='record', number=target, name='Registered')
            dwg = dict(entityHandle='A', tag='ROOMNUM', sha256=SOURCE, sectionId='sheet',
                       rawText=label, anchorDwg=[100, 200])
            refs = drawing_references(dict(records=[record]), {'record': dict(dwg=dwg)})
            room = dict(number=label, name='Drawing', source=dict(handle='A', sheet='sheet', anchorDrawing=[100, 200]))
            self.assertEqual(reference_match(room, refs)[0], status)
            for attr, value in [('handle', 'B'), ('sheet', 'other'), ('anchorDrawing', [100.2, 200])]:
                changed = copy.deepcopy(room)
                changed['source'][attr] = value
                self.assertIsNone(reference_match(changed, refs))
            self.assertIsNone(reference_match(room, {'A': refs['A'] * 2}))
            self.assertFalse(drawing_references(dict(records=[record]), {'record': dict(dwg=dict(dwg, sha256='other'))}))

    @unittest.skipUnless((PRIVATE / f'geometry-{GEOMETRY}.json').exists(), 'local drawing replay only')
    def test_pinned_private_matches(self):
        from review_map import PAGE, REVIEW_OUTLINES

        drawings = json.loads((PRIVATE / f'geometry-{GEOMETRY}.json').read_bytes())['floors']
        plans = {f['id']: f for f in json.loads((PAGE / 'facility-floors.json').read_bytes())['floors']}
        cells = json.loads((PAGE / 'facility-cells.json').read_bytes())
        for floor in drawings:
            if floor['id'] in ('cad-09-1', 'cad-11-1'):
                number = '09-118' if floor['id'] == 'cad-09-1' else '11-112'
                room, = [r for r in floor['rooms'] if r['number'] == number]
                region, = [r for r in floor['regions'] if r['roomKey'] == room['key']]
                face = rendered_area(area_path(drawing_area(region, room['anchorMetres'])))
                self.assertTrue(face.is_valid)
                if number == '09-118':
                    self.assertEqual(len(face.interiors), 2)
                else:
                    matches = dict(facility_matches(floor, plans['11-1'], cells['11-1']))
                    for tag in ('11-107', '11-118'):
                        self.assertEqual(face.intersection(rendered_area(matches[tag])).area, 0)
            if floor['id'] == 'cad-14-1':
                conflicts = {}
                hits = dict(facility_matches(floor, plans['14-2'], cells['14-2'], conflicts))
                self.assertLessEqual(set(FACILITY_LABELS), set(hits))
                self.assertLessEqual({'14-206', '14-208', '14-208A', '14-210'}, set(hits))
                self.assertNotIn('14-208', conflicts)
                self.assertFalse({'14-252', '14-256', '14-258', '14-260', '14-262'}.intersection(hits))
            if floor['id'] in REVIEW_OUTLINES:
                self.assertEqual(set(dict(outline_proposals(floor))), REVIEW_OUTLINES[floor['id']])
