"""python3 scripts/indoor-maps/test_revit_changes.py"""
import gzip
import json
import math
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from export_revit_changes import CHANGES, EAST, FOOT, HERE, NORTH, TURN, to_revit
from floor_tiles import PAGE, decode
from walk_panes import GLASS

changes = json.loads(CHANGES.read_text())


class RevitChanges(unittest.TestCase):
    def test_undoes_the_placement_of_the_model_on_the_page(self):
        script = (HERE / 'revit-reference.mjs').read_text()
        for text in (f'Math.cos({TURN})', f'projectX = {EAST}', f'projectY = {NORTH}', changes['model'],
                     'mm(x * c - y * s)', 'mm(-x * s - y * c)'):
            self.assertIn(text, script)
        for point in changes['alignment']['corners']:
            u, v, h = to_revit(*point)
            x, y = u + EAST, v + NORTH
            c, s = math.cos(TURN), math.sin(TURN)
            back = [(x * c - y * s) * FOOT, h * FOOT, (-x * s - y * c) * FOOT]
            np.testing.assert_allclose(back, point, atol=1e-6)

    def test_lists_the_panes_the_exterior_shows(self):
        faces = decode(gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes()))[0]
        glass = {tuple(p) for p in faces[faces[:, 0, 3] == GLASS][:, :, :3].reshape(-1, 3).tolist()}
        for pane in changes['panes']:
            self.assertLessEqual({tuple(p) for p in pane['corners']}, glass, pane['id'])

    def test_checks_alignment_by_the_roof_as_the_model_gives_it(self):
        edges = json.loads(gzip.decompress((PAGE / 'campusPhotoEdges.bin').read_bytes()))['edges']
        roof = {tuple(e[i:i + 3]) for e in edges if e[1] == changes['alignment']['element'] for i in (2, 5)}
        self.assertEqual({tuple(p) for p in changes['alignment']['corners']}, roof)

    def test_lists_piers_the_map_leaves_out(self):
        posts = {json.dumps([p['floor'], p['at'], p['ring']])
                 for p in json.loads((PAGE / 'wall-posts.json').read_text()) if p['action'] == 'remove'}
        for pier in changes['mapOnlyPiers']:
            self.assertIn(json.dumps([pier['floor'], pier['at'], pier['ring']]), posts)


if __name__ == '__main__':
    unittest.main()
