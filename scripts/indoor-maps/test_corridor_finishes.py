"""Offline display tests with mm-sized synthetic visitor faces."""
import unittest

import numpy as np
import shapely as sh

from corridor_finishes import corridor_finishes, threshold_faces


def paint(area, y, colour):
    return [[(x, y, z, colour) for x, z in tri.exterior.coords[:-1]]
            for tri in sh.get_parts(sh.constrained_delaunay_triangles(area))]


def threshold():
    corners = [(1000, 300), (1000, 1100), (1120, 1100), (1120, 300)]

    def face(ids, y):
        return [(corners[i][0], y, corners[i][1], 0x9ecbf1) for i in ids]

    faces = [face(ids, y) for y in (0, 25) for ids in ((0, 1, 2), (2, 3, 0))]
    for a, b in zip(corners, corners[1:] + corners[:1]):
        x, z = a
        u, v = b
        faces.extend([[(x, 0, z, 0x84abcb), (u, 0, v, 0x84abcb), (x, 25, z, 0x84abcb)],
                      [(x, 25, z, 0x84abcb), (u, 0, v, 0x84abcb), (u, 25, v, 0x84abcb)]])
    return faces


def area(box, y=600):
    return [y, [np.asarray(box.exterior.coords[:-1]).ravel().tolist()]]


class CorridorFinishes(unittest.TestCase):
    def test_repeated_column_boxes_require_a_grid_and_floor_support(self):
        holes = [sh.box(x - 400, -400, x + 400, 400) for x in [0, 5000, 12600]]
        boxes = [p.buffer(-100, join_style='mitre') for p in holes]
        aperture = sh.box(-110, -110, 110, 110)
        floor = sh.box(-1000, -1000, 14000, 1000)
        for colour in (0xdcebf2, 0xdfb6bd):
            faces = paint(floor.difference(aperture), 5, 0xf7f7f5)
            faces += paint(floor.difference(sh.union_all(holes)), 25, colour)
            faces += paint(sh.union_all(boxes), 25, 0xf7f7f5)
            caps, _ = corridor_finishes(np.asarray(faces, dtype=int), {}, [], [], 7400, [])
            covered = sh.union_all([p for p, _, tint in caps if tint == colour])
            self.assertTrue(covered.covers(sh.Point(200, 0)))
            self.assertTrue(covered.covers(sh.Point(5000, 0)))
            self.assertTrue(covered.disjoint(holes[2]))
            self.assertEqual(covered.intersection(aperture).area, 0)

    def test_red_and_blue_stop_at_faces_and_keep_free_edges(self):
        for tint in (0xdcebf2, 0xdfb6bd):
            faces = paint(sh.box(-500, -500, 3000, 3000), 5, 0xf7f7f5)
            faces += paint(sh.box(0, 0, 1000, 2000), 25, tint) + threshold()
            rooms = {'A': area(sh.box(1120, 0, 2000, 1200)), 'B': area(sh.box(1120, 1320, 2000, 2000))}
            faces = np.asarray(faces, dtype=int)
            caps, doors = corridor_finishes(faces, rooms, [], [], 10400, [])
            self.assertEqual(set(doors), set(threshold_faces(faces).ravel() * 3))
            self.assertEqual({(y, colour) for _, y, colour in caps}, {(10426, tint)})
            colour = sh.union_all([shape for shape, _, _ in caps])
            self.assertTrue(colour.covers(sh.box(1000, 0, 1120, 2000)))
            self.assertFalse(colour.intersects(sh.Point(1150, 1250)))
            self.assertFalse(colour.intersects(sh.Point(-30, 100)))

    def test_deep_reveal_requires_a_continuous_facing_edge(self):
        for width, length, expect in [(468, 2000, True), (684, 2000, True),
                                      (684, 180, False), (800, 2000, False)]:
            faces = paint(sh.box(-500, -500, 3000, 3000), 5, 0xf7f7f5)
            faces += paint(sh.box(0, 0, 1000, 2000), 25, 0xdcebf2)
            rooms = {'A': area(sh.box(1000 + width, 0, 2500, length))}
            caps, _ = corridor_finishes(np.asarray(faces, dtype=int), rooms, [], [], 1000, [])
            self.assertEqual(bool(caps), expect)
            if expect:
                self.assertEqual(sh.union_all([p for p, _, _ in caps]).area, length * width)

    def test_hole_stair_and_actual_wall_protect_door_on_split_floor(self):
        missing = sh.box(1000, 400, 1120, 600)
        step = sh.box(1000, 1300, 1120, 1500)
        wall = sh.box(1050, 800, 1120, 900)
        slab = sh.box(-500, -500, 3000, 3000).difference(missing)
        faces = paint(slab, 5, 0xf7f7f5) + paint(sh.box(0, 0, 1000, 2000), 25, 0xdcebf2)
        faces += paint(step, 300, 0xbdd5c9) + threshold()
        faces = np.asarray(faces, dtype=int)
        faces[:, :, 1] += 2000
        rooms = {'A': area(sh.box(1120, 0, 2000, 2000), 2600)}
        caps, doors = corridor_finishes(faces, rooms, [], [], 1000, [(1000, wall)])
        self.assertFalse(doors)
        self.assertEqual({y for _, y, _ in caps}, {1026})
        colour = sh.union_all([shape for shape, _, _ in caps])
        self.assertEqual(colour.intersection(sh.union_all([step, missing, wall])).area, 0)
        self.assertTrue(colour.covers(sh.Point(1100, 1800)))

    def test_room_to_room_threshold_has_no_hall_paint(self):
        faces = paint(sh.box(-500, -500, 6000, 3000), 5, 0xf7f7f5)
        faces += paint(sh.box(4000, 0, 5000, 2000), 25, 0xdcebf2) + threshold()
        rooms = {'A': area(sh.box(1120, 0, 2000, 2000)), 'B': area(sh.box(0, 0, 1000, 2000))}
        caps, offsets = corridor_finishes(np.asarray(faces, dtype=int), rooms, [], [], 4400, [])
        self.assertEqual(len(offsets), 12)
        self.assertFalse(caps)
        wall = sh.box(1000, 0, 1120, 300)
        _, offsets = corridor_finishes(np.asarray(faces, dtype=int), rooms, [], [], 4400, [(4400, wall)])
        self.assertFalse(offsets)

    def test_end_of_room_plate_at_perpendicular_partition(self):
        faces = paint(sh.box(-200, -200, 2500, 2500), 5, 0xf7f7f5)
        faces += paint(sh.box(0, 0, 1000, 2000), 25, 0xdfb6bd) + threshold()
        faces = np.asarray(faces, dtype=int)
        for start, expected in [(350, 12), (500, 0)]:
            rooms = {'A': area(sh.box(1120, start, 1900, 2000))}
            _, offsets = corridor_finishes(faces, rooms, [], [], 4400, [])
            self.assertEqual(len(offsets), expected)

    def test_short_return_beside_05_413_door(self):
        # A 120 mm partition ends 24 mm before the 25 mm jamb reveal.
        room = sh.box(1120, 662, 2000, 2000).difference(sh.box(1100, 686, 1145, 1800))
        hall = sh.box(0, 0, 1000, 2000).difference(sh.box(975, 686, 1100, 1800))
        rooms = {'A': area(sh.box(1120, 0, 2000, 542)), 'B': area(room)}
        faces = paint(sh.box(-250, -250, 2250, 2250), 5, 0xf7f7f5) + paint(hall, 25, 0xdcebf2)
        caps, _ = corridor_finishes(np.asarray(faces, dtype=int), rooms, [], [], 10400, [])
        fill = sh.union_all([shape for shape, _, _ in caps])
        self.assertTrue(fill.covers(sh.Point(1060, 674)))
        self.assertFalse(fill.intersects(sh.Point(1150, 600)))
