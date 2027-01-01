"""uv run --with numpy --with pillow --with scipy --with opencv-python-headless python -m unittest discover -s scripts/photo-library-server/review"""

import unittest

import numpy as np

from look import Camera, between, draw, edges, meeting


def camera(id, eye, bearing=0.0, shift=0.0):
    """Looks level from eye, bearing 0 to the north, which is -z. The picture is square and 90° wide."""
    b = np.radians(bearing)
    turn = np.array([[np.cos(b), 0, np.sin(b)], [0, -1, 0], [np.sin(b), 0, -np.cos(b)]])
    return Camera(id, {'M': np.column_stack([turn, -turn @ np.array(eye, float)]).tolist(), 'K': [0.5 + shift, 0.5, 0.5, 0.5]})


class Measures(unittest.TestCase):
    def setUp(self):
        self.photos = [camera('a', (0, 1.6, 0)), camera('b', (4, 1.5, -1), -40), camera('c', (-3, 1.7, 0), 30, shift=0.1)]
        self.place = np.array([0.5, 2.2, -5.0])

    def looks(self):
        return [(c, *c.share(self.place)[:2]) for c in self.photos]

    def test_a_place_goes_into_the_picture_and_back(self):
        for c, u, v in self.looks():
            np.testing.assert_allclose(c.on_level(u, v, 2.2), self.place, atol=1e-9)
            np.testing.assert_allclose(c.on_wall(u, v, (-2, -5), (3, -5)), (2.5, 2.2), atol=1e-9)

    def test_right_and_up_are_where_a_person_sees_them(self):
        u, v, ahead = self.photos[0].share([1, 2.6, -5])
        self.assertGreater(u, 0.5)
        self.assertLess(v, 0.5)
        self.assertAlmostEqual(ahead, 5)

    def test_a_view_looks_at_its_target_with_the_head_up(self):
        c, _ = between(np.array([1, 1.6, 2.0]), np.array([4, 1.6, -3.0]), 300)
        np.testing.assert_allclose(c.share([4, 1.6, -3])[:2], (0.5, 0.5), atol=1e-9)
        self.assertLess(c.share([4, 2.6, -3])[1], 0.5)
        self.assertGreater(c.share([5, 1.6, -3])[0], 0.5)

    def test_photos_from_different_sides_meet_in_one_place(self):
        place, off = meeting([(c.eye, c.ray(u, v)) for c, u, v in self.looks()])
        np.testing.assert_allclose(place, self.place, atol=1e-9)
        self.assertLess(max(off), 1e-9)

    def test_one_line_of_sight_tells_no_distance(self):
        c, u, v = self.looks()[0]
        with self.assertRaises(ValueError):
            meeting([(c.eye, c.ray(u, v)), (c.eye, c.ray(u, v))])

    def test_the_nearer_face_hides_the_other_and_glass_hides_nothing(self):
        def wall(z, half):
            return [[(-half, -9, z), (half, -9, z), (half, 9, z)], [(-half, -9, z), (half, 9, z), (-half, 9, z)]]

        at = np.array(wall(-6, 20) + wall(-3, 1) + wall(-2, 20), float)
        facts = {'names': ['walls', 'column', 'glass']}
        model = (at, None, np.array([0, 0, 1, 1, 2, 2]), np.zeros(6, int), facts)
        which, depth, faces = draw(self.photos[0], model, 60, 60)
        self.assertIn(which[30, 30], (2, 3))
        self.assertAlmostEqual(depth[30, 30], 3, places=5)
        self.assertIn(which[30, 2], (0, 1))
        line = edges(which, depth, faces, model[3])
        self.assertTrue(line[30].any())
        self.assertFalse(line[30, 25:35].any())


if __name__ == '__main__':
    unittest.main()
