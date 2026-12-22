"""Door alignment regressions without the private building model."""
import gzip
import json
import unittest

import numpy as np

from corridor_finishes import DOOR, SHADE
from door_alignment import deep_thresholds
from floor_patches import payload
from floor_tiles import PAGE, decode, public_tiles


class DoorAlignment(unittest.TestCase):
    def test_normal_distinguishes_same_size_footprints_on_split_levels(self):
        # The same rectangle, reversed vertex order and opposite choices
        # of jamb pair. The centre alone cannot distinguish stacked sills.
        xy = np.array([[0, 0], [1000, 0], [1000, 950], [0, 950]])
        master = dict(
            alignment=dict(rotationRadians=0, horizontalMetresPerFoot=.3048, originFeet=[0, 0]),
            nativeLevels=[dict(id=i, elevationFeet=i * 1000 / 304.8) for i in (0, 1)],
            doors=[dict(levelId=i, footprintFeet=(xy * [1, -1] / 304.8).tolist(), normalFeet=n)
                   for i, n in enumerate(([1, 0], [0, 1]))],
        )
        for start in range(4):
            faces = np.zeros((24, 3, 4), dtype=int)
            for i, block in enumerate((faces[:12], faces[12:])):
                block[:, :, 3] = SHADE
                block[:4, :, 3] = DOOR
                block[:2, :, 1] = 1000 * (1 + i)
                block[2:4, :, 1] = 1000 * (1 + i) + 25
                ring = np.roll(xy, start, axis=0)
                block[:4, :, [0, 2]] = ring[[[0, 1, 2], [2, 3, 0], [2, 1, 0], [0, 3, 2]]]
            self.assertEqual(deep_thresholds('1', master, faces, lambda points, _: points), [0, 6])

    def test_print_room_sill_lies_across_the_08_247_approach(self):
        details = payload(gzip.decompress((PAGE / 'floor-details-2.bin').read_bytes()))
        pin = json.loads((PAGE / 'visitor.json').read_bytes())
        faces, _ = decode(gzip.decompress(public_tiles(pin)['2']))
        # The path passes through the centre of the opening. The 950 mm
        # leaf runs between the jambs, across that path, in both caps.
        found = 0
        for offset in details['deepThresholds']:
            cap = faces[offset // 3:offset // 3 + 2, :, :][:, :, [0, 2]]
            if np.linalg.norm(cap.mean(axis=(0, 1)) - [7481, -66171]) > 2:
                continue
            found += 1
            self.assertIn(offset, details['roomDoors'])
            span = min([cap[0, 1] - cap[0, 0], cap[1, 1] - cap[0, 0]], key=np.linalg.norm)
            self.assertAlmostEqual(np.linalg.norm(span), 950, delta=2)
            travel = np.array([6906, -65984]) - [7996, -66295]
            self.assertLess(abs(span @ travel) / np.linalg.norm(span) / np.linalg.norm(travel), .01)
        self.assertEqual(found, 2)
