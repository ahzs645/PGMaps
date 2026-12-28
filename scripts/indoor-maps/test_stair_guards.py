"""Check exposed edges and upper approaches in the published cutaway."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_details import slab_top
from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles
from stair_guards import GUARDS


class StairGuards(unittest.TestCase):
    def test_approaches_are_open_and_drop_edges_are_protected(self):
        approaches = {
            '2': [(-16897, -139826)],  # 08-S203
            '3': [(5402, -60505), (-18191, -129285)],  # 08-S301, 08-S304
            '4': [(-14889, 36649)],  # 04-S402
        }
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        for level, base in zip('1234', [-1000, 4400, 7400, 10400]):
            data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            length = int.from_bytes(data[:4], 'little')
            detail = decode(data[4:4 + length])[0][:HEADER.unpack_from(data, 4)[3] // 3]
            tile = gzip.decompress(tiles[level])
            visitor = decode(tile)[0][:HEADER.unpack_from(tile)[4] // 3]
            visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, payload(data)['overhead'])]
            visitor[:, :, 1] += base
            faces = np.vstack([visitor, detail])
            if level in ('1', '2'):
                # Raised stair room solids at 04-S102 and 10-S204.
                landing = (-17530, 37850) if level == '1' else (-617, -185397)
                height = 1600 if level == '1' else 600
                solid = slab_top(faces[faces[:, 0, 3] == 0xf1f2f4], base + height)
                self.assertFalse(sh.contains_xy(solid, *landing), level)
            if level == '1':
                continue

            walls = slab_top(faces[faces[:, 0, 3] == 0xdeded9], base + 610)
            rails = faces[faces[:, 0, 3] == 0x305465]
            tops = slab_top(rails, base + 1100)
            for point in approaches[level]:
                self.assertGreater(sh.Point(point).distance(walls.union(tops)), 350, point)
            if level == '3':
                self.assertTrue(sh.contains_xy(walls, 49000, 4830), '05-S304')
            for name, (lip, landing) in GUARDS.get(level, {}).items():
                self.assertTrue(tops.buffer(1).covers(sh.LineString(lip)), name)
                if landing:
                    x, z, drop = landing
                    end = [x, base + 1100 - drop, z]
                    self.assertLess(np.linalg.norm(rails[:, :, :3] - end, axis=2).min(), 27, name)

            deck = slab_top(detail[detail[:, 0, 3] == 0xdcebf2], base + 25)
            self.assertTrue(sh.contains_xy(deck, 21130, -191480), f'10-S{level}03')
            if level != '4':
                self.assertTrue(sh.contains_xy(deck, -530, -185627), f'10-S{level}04')
