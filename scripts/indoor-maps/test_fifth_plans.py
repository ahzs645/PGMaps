"""Checks on the visitor packet, independent of the private DWG."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from fifth_plans import DISPLAY, packet


def footprint(triangles):
    points = np.asarray(triangles).reshape(-1, 3, 3)
    flat = points[np.ptp(points[:, :, 1], axis=1) == 0]
    return sh.union_all(sh.polygons(flat[:, :, [0, 2]]))


class FifthPlans(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.packet = json.loads(gzip.decompress(DISPLAY.read_bytes()))
        cls.floors = {b['code']: b['floors'][0] for b in cls.packet['buildings']}

    def test_only_the_reviewed_sheet_numbers_and_no_routes(self):
        self.assertIs(self.packet['routingEligible'], False)
        expected = {'04': ['501', '502', '503', 'S501'], '08': ['500', 'S501', 'S502'],
                    '10': ['5000', '5500', 'S501', 'S502']}
        self.assertEqual(list(self.floors), list(expected))
        for b in self.packet['buildings']:
            floor, = b['floors']
            code = b['code']
            self.assertEqual(floor['id'], f'{code}-5')
            self.assertEqual([r['number'] for r in floor['rooms']], [f'{code}-{n}' for n in expected[code]])
            self.assertFalse(floor.get('connections'))
            self.assertFalse(floor['traces'])
            self.assertTrue(all(r['name'] in ('', 'Stair', 'Vestibule') for r in floor['rooms']))

    def test_drawing_preserves_the_detached_stair_and_separate_wings(self):
        for code, floor in self.floors.items():
            rooms = floor['rooms']
            areas = [footprint(r['positions']) for r in floor['regions']]
            for region, area in zip(floor['regions'], areas, strict=True):
                self.assertTrue(area.contains(sh.Point(rooms[region['room']]['at'])))
            outline = sh.union_all(areas)
            self.assertEqual(len(sh.get_parts(outline)), 1 if code == '04' else 2)
            self.assertAlmostEqual(outline.area, sum(a.area for a in areas))
            stairs = footprint(floor['stairs'])
            for region, area in zip(floor['regions'], areas, strict=True):
                if rooms[region['room']]['name'] == 'Stair':
                    self.assertEqual(len(sh.get_parts(stairs.intersection(area))), 2)
                else:
                    self.assertTrue(stairs.disjoint(area))
            self.assertTrue(outline.covers(stairs))

    def test_openings_cut_the_walls_at_both_room_and_exterior_doors(self):
        for code, floor in self.floors.items():
            walls = footprint(floor['walls'])
            self.assertEqual(len(floor['openings']), 5)
            self.assertEqual(sum(d['betweenRooms'] for d in floor['openings']), {'04': 3, '08': 1, '10': 2}[code])
            for door in floor['openings']:
                span = sh.LineString(np.reshape(door['span'], (2, 2)))
                self.assertAlmostEqual(span.intersection(walls).length, 0)
                self.assertTrue(walls.covers(span.boundary))

    def test_generated_packet_keeps_the_reviewed_geometry(self):
        # Ignore triangulation order, which can differ between GEOS versions.
        for building in packet()['buildings']:
            stored = self.floors[building['code']]
            generated, = building['floors']
            for key in ('rooms', 'openings', 'treads'):
                self.assertEqual(generated[key], stored[key])
            for key in ('walls', 'stairs'):
                self.assertTrue(footprint(generated[key]).equals(footprint(stored[key])))


if __name__ == '__main__':
    unittest.main()
