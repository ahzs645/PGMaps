"""Synthetic visitor millimetres. A round recess alone is never a join."""
import unittest

import numpy as np
import shapely as sh

from room_recesses import embedded_column, scan_level


def room(side, radius=300, offset=60, height=600):
    # Mirrored rooms around one post, with a 120 mm partition by default.
    end = np.arccos(offset / radius)
    angle = np.linspace(-end, end, 11)
    arc = radius * np.column_stack((np.cos(angle), np.sin(angle)))
    ring = np.vstack(([offset, -1000], arc, [offset, 1000], [1000, 1000], [1000, -1000]))
    return height, [np.rint(ring * [side, 1]).astype(int).ravel().tolist()]


def faces(area, y=5, colour=0xf7f7f5):
    return [[(x, y, z, colour) for x, z in tri.exterior.coords[:-1]]
            for tri in sh.constrained_delaunay_triangles(area).geoms]


class RoomRecesses(unittest.TestCase):
    def setUp(self):
        self.rooms = {'A': room(-1), 'B': room(1)}
        self.plate = sh.box(-500, -500, 500, 500)
        self.faces = faces(self.plate)

    def scan(self, walls=(), omit=(), cells=()):
        return list(scan_level(np.asarray(self.faces, dtype=int), self.rooms, cells, omit, walls, 4400))

    def test_matching_faces_report_one_join(self):
        (item, owners, reason), = self.scan()
        self.assertIsNone(reason)
        self.assertEqual(owners, ['A', 'B'])
        self.assertEqual((item.kind, item.corner, item.radius), ('round', (0, 0), 300))

    def test_opposite_face_must_be_on_same_plane(self):
        self.rooms.pop('B')
        self.assertEqual(self.scan()[0][2], 'Check the opposite face')
        self.rooms['B'] = room(1, height=2600)
        self.assertEqual([reason for _, _, reason in self.scan()], ['Check the opposite face'] * 2)

    def test_square_returns_stay_in_review_even_on_both_faces(self):
        ring = np.array([[60, -1000], [60, -150], [260, -150], [260, 150],
                         [60, 150], [60, 1000], [1000, 1000], [1000, -1000]])
        self.rooms = {name: (600, [(ring * [side, 1]).ravel().tolist()])
                      for name, side in [('A', -1), ('B', 1)]}
        self.assertEqual([(item.kind, reason) for item, _, reason in self.scan()],
                         [('square', 'Check the opposite face')] * 2)

    def test_incompatible_profiles_and_separation_require_review(self):
        for second in (room(1, radius=315), room(1, offset=150), room(1, offset=20)):
            self.rooms['B'] = second
            self.assertEqual(self.scan()[0][2], 'Different profiles or partition widths')

    def test_unlabelled_third_cell_vetoes_join(self):
        cell = (0, 600, 0, 0, [[-40, -40, 40, -40, 40, 40, -40, 40]])
        self.assertEqual(self.scan(cells=[cell])[0][2], 'More than two adjoining rooms')

    def test_door_stairs_corridors_and_walls_block_only_their_plane(self):
        obstacle = sh.box(-30, -30, 30, 30)
        blocked = 'Near a door, stair, wall or corridor'
        for colour in (0x9ecbf1, 0xbdd5c9, 0xdcebf2, 0xdfb6bd, 0xdeded9):
            self.faces = faces(self.plate) + faces(obstacle, 25, colour)
            self.assertEqual(self.scan()[0][2], blocked)
        self.faces = faces(self.plate) + faces(obstacle, 2025, 0x9ecbf1)
        self.assertIsNone(self.scan(walls=[(6400, obstacle)])[0][2])
        self.assertEqual(self.scan(walls=[(4400, obstacle)])[0][2], blocked)

    def test_retired_triangle_and_small_slab_hole_each_veto_join(self):
        self.assertEqual(self.scan(omit=[3])[0][2], 'Incomplete floor support')
        self.faces = faces(self.plate.difference(sh.box(200, 50, 210, 60)))
        self.assertEqual(self.scan()[0][2], 'Incomplete floor support')

    def test_one_column_must_cover_the_whole_patch_and_meet_both_wall_returns(self):
        del self.rooms['A']
        item = self.scan()[0][0]
        post = sh.Point(0, 0).buffer(300, quad_segs=32)
        wall = sh.box(0, -900, 60, 900)

        def classify(posts, walls, doors=()):
            return embedded_column(item, sh.STRtree(posts), sh.STRtree(walls), sh.STRtree(doors))

        self.assertIsNone(classify([post], [wall]))
        self.assertIsNotNone(classify([], [wall]))
        self.assertIsNotNone(classify([post, post], [wall]))
        self.assertIsNotNone(classify([post.buffer(-15)], [wall]))
        self.assertIsNotNone(classify([post], []))
        self.assertIsNotNone(classify([post], [sh.box(0, -900, 60, 0)]))
        self.assertIsNotNone(classify([post], [wall], [sh.box(0, 330, 120, 1100)]))

    def test_model_match_still_requires_clear_supported_and_separable_room(self):
        del self.rooms['A']
        outer = sh.Polygon(np.reshape(self.rooms['B'][1][0], (-1, 2)))
        self.faces += faces(outer, 600, 0xbba9e6)
        self.faces.append([(1000, y, z, 0x999999) for y, z in [(25, -1000), (25, 1000), (600, 1000)]])
        material = [dict(kind=k, topElevationFeet=20, partsFeet=[[list(p.exterior.coords)]])
                    for k, p in [('column', sh.Point(0, 0).buffer(300, quad_segs=32)),
                                 ('wall', sh.box(0, -900, 60, 900))]]
        master = dict(alignment=dict(originFeet=[0, 0], rotationRadians=0, horizontalMetresPerFoot=.001),
                      nativeLevels=[dict(id=1, elevationFeet=0)], doors=[],
                      nativeMaterialSections=dict(levels=[dict(levelId=1, cutElevationFeet=.1, sections=material)]),
                      nativeMaterialSectionSupplement=dict(levels=[]))

        def reason(omit=(), walls=(), cells=()):
            result, = scan_level(np.asarray(self.faces, dtype=int), self.rooms, cells, omit, walls, 0,
                                 master, lambda points, _: points)
            return result[2]

        self.assertIsNone(reason())
        self.assertEqual(reason(omit=[0]), 'Incomplete floor support')
        self.assertIsNotNone(reason(walls=[(0, sh.box(50, -10, 100, 10))]))
        self.assertIsNotNone(reason(cells=[(0, 600, 0, 0, [[65, 5, 75, 5, 75, 10, 65, 10]])]))
        self.faces.append([(1000, y, z, 0xcccccc) for y, z in [(25, -10), (25, 10), (600, 10)]])
        self.assertEqual(reason(), 'Cannot separate the room mesh from neighbouring faces')
