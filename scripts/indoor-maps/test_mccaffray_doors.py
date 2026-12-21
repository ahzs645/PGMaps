"""Offline CJMH door checks on the combined visitor and cutaway drawing."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_details import slab_top
from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles


def surfaces(level, height):
    raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
    meta = payload(raw)
    _, count, _, common, _ = HEADER.unpack_from(raw, 4)
    points = np.frombuffer(raw, '<i4', count * 4, 4 + HEADER.size).reshape(4, count).T
    panels = meta['passageDoors']
    detail = decode(raw[4:4 + int.from_bytes(raw[:4], 'little')])[0][:common // 3]
    tile = gzip.decompress(public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))[level])
    visitor = decode(tile)[0][:HEADER.unpack_from(tile)[3] // 3]
    omit = meta['overhead'] + meta['roomDoors'] + panels['offsets']
    visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, omit)]
    visitor[:, :, 1] += height
    shared = np.vstack([visitor, detail])
    frames = points[panels['indices']].reshape(-1, 3, 4)
    sills = points[meta['roomSills']].reshape(-1, 3, 4)
    return shared, frames, sills


def top(faces, y, tint):
    return slab_top(faces[faces[:, 0, 3] == tint], y)


class McCaffrayDoors(unittest.TestCase):
    def test_two_banks_at_1052_and_both_leaves_of_the_1101_vestibule(self):
        faces, frames, _ = surfaces('2', 4400)
        outer = top(faces, 5010, 0x83b9eb)
        inner = top(frames, 5000, 0x9ecbf1)
        walls = top(faces, 5010, 0xdeded9).union(top(frames, 5000, 0xdeded9))
        for p in [(38810, 125186), (39668, 128131), (64412, 175900)]:
            self.assertTrue(sh.contains_xy(outer, *p), p)
        for p in [(41334, 124454), (42178, 127354), (64024, 174567)]:
            self.assertTrue(sh.contains_xy(inner, *p), p)
        # No wall in the first mapped passage or behind the restored pair.
        for p, q in [((40874, 124587), (41809, 124315)), ((38894, 128356), (42871, 127153))]:
            self.assertGreater(sh.LineString([p, q]).distance(walls), 550)
        for p in [(39244, 126675), (42565, 128694), (63313, 174774), (64726, 174364)]:
            self.assertTrue(sh.contains_xy(walls, *p), p)

    def test_missing_room_sills_follow_the_room_door_switch(self):
        for level, height, centres in [
            ('2', 4400, [(78050, 167682), (67320, 147306), (63408, 116600),
                         (63062, 115462), (64839, 116638), (64371, 115081)]),
            ('3', 7400, [(51965, 153587), (48622, 157759), (67937, 152137), (62888, 150418),
                         (47472, 140339), (59557, 136847), (56354, 112112)]),
            ('4', 10400, [(47477, 140324), (59548, 136836), (62879, 150400), (67931, 152124),
                          (48603, 157702), (51631, 109280), (54486, 108449)]),
        ]:
            shared, frames, sills = surfaces(level, height)
            optional = top(sills, height + 43, 0x9ecbf1)
            fixed = top(shared, height + 43, 0x9ecbf1).union(top(frames, height + 600, 0x9ecbf1))
            walls = top(shared, height + 610, 0xdeded9)
            for p in centres:
                self.assertTrue(sh.contains_xy(optional, *p), p)
                self.assertFalse(sh.contains_xy(fixed, *p), p)
                self.assertGreater(walls.distance(sh.Point(p)), 285, p)
