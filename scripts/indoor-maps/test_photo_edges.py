"""Synthetic checks for the exterior extractor. No model or photographs required."""
import unittest

import shapely as sh

from photo_edges import native_edges, openings, shell_edges


def frame(key, distance, bottom=500, top=2500):
    box = [[x, y, z] for y in (bottom, top) for x, z in [
        (4000, distance), (6500, distance), (6500, distance + 40), (4000, distance + 40),
    ]]
    return key, 'window', box


class ExteriorPhotoEdges(unittest.TestCase):
    def test_thin_loading_canopy_keeps_three_exposed_lips_and_no_wall(self):
        canopy = sh.box(1, -3, 5, 0)
        block = sh.box(0, 0, 10, 8)
        walls, edges = shell_edges([(canopy, block, 4200, 4400)])
        self.assertFalse(walls)
        self.assertEqual([kind for kind, *_ in edges], ['roofline'] * 3)

    def test_continuous_wall_ignores_storey_seams_but_keeps_real_gaps(self):
        block = sh.box(0, 0, 10, 8)
        bands = [(block, block, 0, 3000), (block, sh.Polygon(), 3000, 6000)]
        walls, edges = shell_edges(bands)
        self.assertEqual(sum(kind == 'roofline' for kind, *_ in edges), 4)
        self.assertEqual([(a[1], b[1]) for kind, a, b in edges if kind == 'corner'], [(0, 6000)] * 4)
        self.assertEqual(len(list(openings(walls, [frame(5, 100, 2000, 4000)]))), 4)
        bands[1] = (block, sh.Polygon(), 3300, 6000)
        walls, _ = shell_edges(bands)
        self.assertFalse(list(openings(walls, [frame(5, 100, 2000, 4000)])))

    def test_only_recessed_exterior_glass_reaches_the_packet(self):
        walls, _ = shell_edges([(sh.box(0, 0, 10, 8), sh.Polygon(), 0, 3000)])
        edges = list(openings(walls, [
            frame(1, 200), frame(2, 1200), frame(3, 100, 3500, 5500), frame(4, 0, 10, 20),
        ]))
        self.assertEqual([key for _, key, *_ in edges], [1] * 4)
        self.assertTrue(all(a[2] == b[2] == 0 for _, _, a, b in edges))

    def test_native_faces_hide_their_triangulation_and_unpublished_vertices(self):
        a, b, c, d = (0, 1000, 0), (5000, 1000, 0), (5000, 1000, 5000), (0, 1000, 5000)
        groups = {'1': [[a, b, c], [a, c, d]]}
        rows = list(native_edges(groups, 'roofline', {a, b, c, d}))
        self.assertEqual(len(rows), 4)
        self.assertFalse(list(native_edges(groups, 'roofline', {a, c})))
