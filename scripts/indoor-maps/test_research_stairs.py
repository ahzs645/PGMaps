"""Check the two visible lanes at 04-S401 in the published drawing."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles


def north_stair(faces, colours):
    x, z = faces[:, :, [0, 2]].mean(1).T
    return faces[np.isin(faces[:, 0, 3], colours) & (abs(x + 41000) < 4500) & (abs(z + 59000) < 4500)]


class ResearchStairs(unittest.TestCase):
    def test_north_well_is_closed_behind_the_turn_on_each_level(self):
        for level, base, top in [('2', 0, 4400), ('3', 4400, 7400), ('4', 7400, 10400)]:
            with self.subTest(level=level):
                data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
                mesh = data[4:4 + int.from_bytes(data[:4], 'little')]
                detail = decode(mesh)[0][:HEADER.unpack_from(mesh)[3] // 3]
                base_faces = north_stair(detail, [0xaac3ce])
                floor = sh.union_all(sh.polygons(base_faces[:, :, [0, 2]]))
                self.assertTrue(floor.contains(sh.Point(-41900, -60200)))
                lining = north_stair(detail, [0x819ba9])
                for y in (base - 10, top + 5):
                    spans = [sh.LineString(t[t[:, 1] == y][:, [0, 2]])
                             for t in lining if (t[:, 1] == y).sum() == 2]
                    self.assertTrue(sh.union_all(spans).buffer(7).covers(floor.boundary))

    def test_departure_is_one_continuous_run_above_the_arrival(self):
        data = gzip.decompress((PAGE / 'floor-details-4.bin').read_bytes())
        tile = gzip.decompress(public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))['4'])
        faces = decode(tile)[0][:HEADER.unpack_from(tile)[4] // 3]
        visible = ~np.isin(np.arange(len(faces)) * 3, payload(data)['overhead'])
        up = north_stair(faces[visible], [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9])
        # Eight whole boxes, each with two top faces, two bottom faces and
        # eight sides. A fragment of any higher step must fail this check.
        self.assertEqual(len(up), 8 * 12)
        np.testing.assert_array_equal(np.unique(up[:, :, 1]), [0, 107, 214, 321, 429, 536, 643, 750, 857])
        footprint = sh.union_all(sh.polygons(up[:, :, [0, 2]]), grid_size=1)
        self.assertEqual(footprint.geom_type, 'Polygon')
        self.assertAlmostEqual(footprint.area / 1e6, 2.1, delta=0.01)

        mesh = data[4:4 + int.from_bytes(data[:4], 'little')]
        detail = decode(mesh)[0][:HEADER.unpack_from(mesh)[3] // 3]
        down = north_stair(detail, [0xbcd7d0, 0x90b6ae])
        self.assertEqual((down[:, :, 1].min(), down[:, :, 1].max()), (7400, 10350))
        landing = down[(down[:, :, 1] == 10285).all(1)]
        last = sh.union_all(sh.polygons(landing[:, :, [0, 2]]), grid_size=1)
        self.assertTrue(last.contains(sh.Point(-41774, -57908)))
        self.assertTrue(footprint.disjoint(last))
