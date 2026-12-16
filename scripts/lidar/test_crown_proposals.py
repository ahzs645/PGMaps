"""Deterministic, small fixtures for the pre-sampling review pass."""
import unittest
import numpy as np
from crown_proposals import proposals


class SurveyCandidates(unittest.TestCase):
    def test_peak_column_and_repeated_pulses(self):
        cloud = np.array([[x/2+.25, y/2+.25, 17-.5*(x*x+y*y)] for x in range(-3,4) for y in range(-3,4)] +
                         [[5.25, .25, h+.25] for h in range(1,7)])
        points = np.repeat(cloud, 30, axis=0)
        pulse = np.arange(len(points))
        rows = proposals(points, pulse, [], 24, len(points))
        self.assertEqual([p['kind'] for p in rows], ['top', 'column'])
        self.assertIsNone(rows[1]['height'])
        self.assertEqual(rows[1]['bands'], 6)
        self.assertEqual(proposals(points, pulse, [[0,0],[5,0]], 24, len(points)), [])
        self.assertEqual(proposals(points, pulse * 0, [], 24, 1), [])
        self.assertEqual(rows[0]['repeats'], 0)


if __name__ == '__main__':
    unittest.main()
