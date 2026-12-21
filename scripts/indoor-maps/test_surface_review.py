"""The scan must distinguish a floor finish from a real gap in the slab."""
import gzip
import unittest

import numpy as np
import shapely as sh

from corridor_finishes import boxed_holes, edge_posts
from floor_details import slab_top
from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode
from room_recesses import recesses
from surface_review import classify, holes, mark
from review_map import as_polygon


class SurfaceReview(unittest.TestCase):
    def test_two_grids_and_an_isolated_box(self):
        for size, inset, pitch in ((710, 100, 6000), (1000, 50, 9000)):
            boxes = [sh.box(x, 0, x+size, size) for x in (0, pitch, 23000)]
            floor = sh.box(-1000, -1000, 25000, 2000).difference(sh.union_all(boxes))
            neutral = sh.union_all([p.buffer(-inset, join_style='mitre') for p in boxes])
            self.assertEqual(len(list(holes(floor))), 3)
            selected = sh.union_all(list(boxed_holes(floor, neutral, None)))
            self.assertTrue(selected.equals(sh.union_all(boxes[:2])))
            self.assertFalse(list(boxed_holes(floor, sh.Polygon(), None)))

    def test_solid_edge_stops_at_chord(self):
        post = sh.Point(0, 0).buffer(320)
        slab = sh.box(0, -3000, 2000, 3000).difference(post)
        patch, = edge_posts(sh.STRtree([post]), slab, slab)
        self.assertAlmostEqual(patch.area, post.area / 2)
        self.assertGreaterEqual(patch.bounds[0], 0)
        self.assertFalse(list(edge_posts(sh.STRtree([]), slab, slab)))

    def test_review_includes_returns_inside_atriums_only_on_request(self):
        opening = sh.box(0, 0, 4000, 6000).union(sh.box(-500, 2000, 0, 3000))
        slab = sh.box(-1000, -1000, 9000, 9000).difference(opening)
        self.assertFalse(list(recesses(slab)))
        item, = recesses(slab, interiors=True)
        self.assertEqual(item.kind, 'square')
        self.assertEqual(item.patch.area, 500000)

    def test_protection_precedes_paint_and_review(self):
        slab = sh.box(0, 0, 8000, 8000)
        post = sh.box(200, 300, 620, 720)
        blank = sh.Polygon()
        for area, support, barriers, expected in [
            (slab, slab, blank, 'fixed'),
            (slab, slab.difference(post), blank, 'protected'),
            (slab, slab, sh.box(600, 500, 1000, 800), 'protected'),
            (slab.difference(post), slab, blank, 'review'),
        ]:
            self.assertEqual(classify(post, area, support, barriers)[0], expected)
        view = dict(items=[], labels=[], title='Floor 1')
        for _ in range(2):
            mark(view, '1', post, 'cutout', 'protected', 'No slab', finish='room')
        pin, = view['items']
        self.assertNotIn('finish', pin)
        self.assertEqual(pin['at'], [.41, .51])

    def test_approved_divider_and_lab_pick_rings(self):
        data = payload(gzip.decompress((PAGE / 'floor-details-1.bin').read_bytes()))
        office, meeting = [as_polygon(data['rooms'][k][1]) for k in ('03-011', '03-015')]
        self.assertAlmostEqual(office.distance(meeting), 140, delta=1)
        self.assertTrue(office.contains(sh.Point(41042, 154320)))
        self.assertTrue(meeting.contains(sh.Point(40950, 153980)))
        self.assertTrue(office.boundary.covers(sh.LineString([(41253, 154149), (40773, 154289)])))
        self.assertTrue(meeting.boundary.covers(sh.LineString([(40734, 154155), (41214, 154015)])))
        self.assertTrue({20, 39}.issubset(data['coveredCells']))
        raw = gzip.decompress((PAGE / 'floor-details-B.bin').read_bytes())
        lab = as_polygon(payload(raw)['rooms']['10-B512'][1])
        self.assertTrue(lab.contains(sh.Point(42984, -163240)))
        self.assertFalse(lab.contains(sh.Point(43140, -162700)))
        mesh = raw[4:4 + int.from_bytes(raw[:4], 'little')]
        f = decode(mesh)[0][:HEADER.unpack_from(mesh)[3] // 3]
        finish = slab_top(f[f[:, 0, 3] == 0xbba9e6], -1600)
        self.assertTrue(finish.contains(sh.Point(42984, -163240)))
        self.assertFalse(finish.contains(sh.Point(43140, -162700)))

    def test_library_and_ground_casings_on_rebuilt_floors(self):
        for level, height, points in [
            ('1', 26, [(-7401, 66074), (-5168, 73747), (-1646, 64400), (587, 72072)]),
            ('2', 4426, [(51239, -22500), (59884, -20061), (52560, 5906), (54067, 126220)]),
            ('3', 7426, [(68544, -17620), (66087, -8966), (57641, -11349), (74925, -6467), (77367, -15100)]),
        ]:
            raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            mesh = raw[4:4 + int.from_bytes(raw[:4], 'little')]
            f = decode(mesh)[0][:HEADER.unpack_from(mesh)[3] // 3]
            paint = slab_top(f[f[:, 0, 3] == 0xdcebf2], height)
            for point in points:
                self.assertTrue(paint.covers(sh.Point(point)), (level, point))
            if level == '3':
                self.assertFalse(paint.covers(sh.Point(60095, -20001)))
                outer, *inner = [np.reshape(r, (-1, 2)) for r in payload(raw)['rooms']['05-324'][1]]
                room = sh.Polygon(outer, inner)
                for x, z in [(40141, -16290), (42584, -24945), (45029, -33609)]:
                    self.assertTrue(room.contains(sh.Point(x, z)))
                    self.assertTrue(slab_top(f, 8000).covers(sh.Point(x, z)))
