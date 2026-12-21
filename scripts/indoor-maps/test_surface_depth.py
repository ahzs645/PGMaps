"""Regression checks for visible faces on the same plane, including rotated walls."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles
from surface_depth import conflicts, split_paint


class SurfaceDepth(unittest.TestCase):
    def test_partial_overlap_preserves_coverage_height_and_winding(self):
        faces = np.array([
            [[0, 0, 0, 1], [0, 200, 0, 1], [200, 0, 100, 1]],
            [[100, 0, 50, 2], [300, 0, 150, 2], [100, 200, 50, 2]],
            [[0, 0, 1, 3], [0, 200, 1, 3], [200, 0, 101, 3]],
        ])
        changed = split_paint(faces)
        self.assertEqual(list(changed), [0])
        parts = np.asarray(changed[0]).reshape(-1, 3, 4)
        self.assertTrue((parts[:, :, 0] == 2 * parts[:, :, 2]).all())
        self.assertTrue((parts[:, :, 3] == 1).all())
        footprint = sh.polygons(parts[:, :, :2])
        self.assertFalse(sh.is_ccw(sh.get_exterior_ring(footprint)).any())
        first, second = sh.polygons(faces[:2, :, :2])
        self.assertTrue(first.difference(second).equals(sh.union_all(footprint)))

    def test_optional_panel_cannot_remove_a_shared_face(self):
        # The raised panel and wall jamb meet end-to-end. With the
        # panel switched off, the original jamb must remain.
        ends = np.array([[[5, 0, 0, c], [5, 100, 0, c], [5, 0, 100, c]]
                         for c in (0xa3a3a0, 0x84abcb, 0xdeded9)])
        self.assertEqual(split_paint(ends, variants=(1, 2)), {1: [], 2: []})

    def assert_separate(self, faces):
        # A point on either side can move a millimetre during clipping,
        # projection back into 3D and integer rounding.
        for ids, _, plane, _, i, j in conflicts(faces, tolerance=1):
            pair = faces[ids[[i[0], j[0]]]]
            self.fail(f'Overlapping visible faces on plane {plane}: {pair}')

    def test_all_exteriors_and_mccaffray_terrace(self):
        for name in ('campus', 'sport', 'lab'):
            with self.subTest(name=name):
                faces = decode(gzip.decompress((PAGE / f'{name}-exterior.bin').read_bytes()))[0]
                self.assert_separate(faces)
                if name == 'campus':
                    deck = faces[(faces[:, :, 1] == 7400).all(1)]
                    triangles = sh.polygons(deck[:, :, [0, 2]])
                    # The roof support used to repaint the slab beside 03-2059.
                    for point in [(42669, 126205), (39859, 123774), (47347, 118481)]:
                        visible = deck[sh.contains_xy(triangles, *point), 0, 3]
                        self.assertEqual(visible.tolist(), [0xa4bbc9])

    def test_every_main_floor_including_passage_jambs(self):
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        for level, base in zip('B1234', (-2200, -1000, 4400, 7400, 10400)):
            with self.subTest(level=level):
                data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
                meta = payload(data)
                raw = data[4:4 + int.from_bytes(data[:4], 'little')]
                _, count, _, common, _ = HEADER.unpack_from(raw)
                vertices = np.frombuffer(raw, '<i4', count * 4, HEADER.size).reshape(4, count).T
                details = decode(raw)[0][meta.get('depth', 0) // 3:common // 3]
                doors = meta['passageDoors']
                panels = vertices[doors['indices']].reshape(-1, 3, 4)
                tile = gzip.decompress(tiles[level])
                source = decode(tile)[0][:HEADER.unpack_from(tile)[3] // 3]
                omit = meta['overhead'] + meta['roomDoors'] + doors['offsets']
                visible = source[~np.isin(np.arange(len(source)) * 3, omit)]
                visible[:, :, 1] += base
                # Apply the browser and Field finish elevations.
                visible[visible[:, :, 3] == 0xf7f7f5, 1] -= 10
                visible[visible[:, :, 3] == 0x9ecbf1, 1] += 18
                self.assert_separate(np.vstack([details, visible, panels]))
