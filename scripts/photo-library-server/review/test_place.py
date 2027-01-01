"""uv run --with numpy --with pillow --with scipy --with opencv-python-headless python -m unittest discover -s scripts/photo-library-server/review"""

import unittest

import numpy as np

from place import beside, camera, degrees, judge, lenses, pose_of, seen, towards

ASPECT = 1.5
EYE = np.array([900.0, 250.0, 850.0])
TURN = towards(EYE, np.array([-50.0, 10.0, 100.0]))
POSE = np.r_[EYE, 0, 0, 0, np.log(0.5 / np.tan(np.radians(36 / 2)))]


def corners(depth, count=16):
    """Roof corners over the whole picture, from as near to as far as `depth` says, and where the camera sees them."""
    rng = np.random.default_rng(3)
    f = float(np.exp(POSE[6]))
    u, v, z = rng.uniform(0.05, 0.95, count), rng.uniform(0.2, 0.9, count), rng.uniform(*depth, count)
    places = np.c_[(u - 0.5) / f * z, (v - 0.5) / (f * ASPECT) * z, z] @ TURN + EYE
    return places, rng.normal(0, 1.5 / 1600, (count, 2))


class Place(unittest.TestCase):
    def setUp(self):
        self.places, self.slip = corners((700, 1700))
        self.shares = seen(POSE, ASPECT, TURN, self.places) + self.slip
        guess = EYE + [150, -60, 200]
        self.start = guess, towards(guess, self.places.mean(0))

    def test_finds_the_place_and_the_lens_of_a_view_from_the_air(self):
        told = judge(self.shares, self.places, ASPECT, self.start)
        off = np.linalg.norm(told['pose'][:3] - EYE)
        self.assertLess(off, 25)
        self.assertLess(off, 4 * (told['along'] + told['sideways'] + told['up']))
        self.assertAlmostEqual(told['lens'], 36, delta=1)
        self.assertFalse(told['mirrored'])

    def test_says_when_the_distance_is_not_known(self):
        near_and_far = judge(self.shares, self.places, ASPECT, self.start)
        places, slip = corners((1190, 1210))
        # A turned wall of things all about as far away: a longer lens from farther off looks the same.
        flat = judge(seen(POSE, ASPECT, TURN, places) + slip, places, ASPECT, self.start)
        self.assertGreater(flat['along'], 5 * near_and_far['along'])
        fit = lambda told: [miss for _, _, miss in lenses(*told, ASPECT, self.start, float(np.exp(POSE[6])))]
        self.assertLess(fit((seen(POSE, ASPECT, TURN, places) + slip, places))[4], fit((self.shares, self.places))[4] / 2)

    def test_knows_a_picture_that_is_printed_mirrored(self):
        self.assertTrue(judge(np.c_[1 - self.shares[:, 0], self.shares[:, 1]], self.places, ASPECT, self.start)['mirrored'])

    def test_one_wrong_pair_is_no_mirror_and_stands_out(self):
        self.shares[5] += [0.06, -0.03]
        told = judge(self.shares, self.places, ASPECT, self.start)
        self.assertFalse(told['mirrored'])
        self.assertEqual(int(np.argmax(told['miss'])), 5)
        self.assertLess(np.linalg.norm(told['pose'][:3] - EYE), 40)

    def test_measures_a_lens_that_bends(self):
        bent = seen(POSE, ASPECT, TURN, self.places, bend=-0.08) + self.slip
        told = judge(bent, self.places, ASPECT, self.start)
        self.assertAlmostEqual(told['bend'], -0.08, delta=0.03)
        self.assertGreater(abs(told['bend']), 3 * told['bend_off'])

    def test_a_third_of_wrong_points_does_not_move_a_photo_matched_to_its_neighbours(self):
        places, slip = corners((8, 40), 120)
        shares = seen(POSE, ASPECT, TURN, places) + slip
        shares[:40] = np.random.default_rng(1).uniform(0, 1, (40, 2))
        pose, turn, agree = pose_of(shares, places, ASPECT)
        self.assertLess(np.linalg.norm(pose[:3] - EYE), 0.3)
        self.assertAlmostEqual(degrees(np.exp(pose[6])), 36, delta=1.5)
        self.assertGreaterEqual(agree, 78)
        self.assertLess(np.abs(camera(pose, ASPECT, turn).M[:, :3] - TURN).max(), 0.02)

    def test_no_photo_beside_it_is_no_answer(self):
        from PIL import Image

        plain = Image.fromarray((np.random.default_rng(0).uniform(0, 255, (300, 450))).astype('uint8'))
        self.assertIsNone(beside(plain, [], None, ASPECT))


if __name__ == '__main__':
    unittest.main()
