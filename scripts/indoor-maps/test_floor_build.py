"""Offline build checks. No private model or exporter checkout required."""
import gzip
import json
from pathlib import Path
import shutil
import tempfile
import unittest

import numpy as np
import shapely as sh

from facility_rooms import facility_outlines
from floor_patches import DEFAULT, apply_changes, changed_floors, compare, payload, read_patches
from floor_tiles import HEADER, PAGE, build_tiles, decode, digest, encode, public_tiles, reconcile
from room_master import FLOORS
from room_walls import add_section


def triangle(colour=0xdcebf2, height=25, labels=b'[]'):
    points = np.array([[0, 1000, 0], [25, 25, height], [0, 0, 1000], [colour] * 3], dtype='<i4')
    return HEADER.pack(1, 3, 3, 3, 3) + points.tobytes() + np.array([0, 1, 1], dtype='<i4').tobytes() + labels


class FloorBuild(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.pin = json.loads((PAGE / 'visitor.json').read_bytes())
        self.model = dict(floors=[dict(levelIds=[n]) for n in (2295121, 311, 694, 400176, 402367)])
        self.patches = read_patches(DEFAULT, self.pin['sha256'], self.model)

    def test_shipped_tiles_match_all_cutaways(self):
        tiles = public_tiles(self.pin)
        drawings = build_tiles(None, tiles)
        self.assertEqual(set(drawings), {*FLOORS, 'campus'})
        for level in FLOORS:
            data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            self.assertEqual(payload(data)['tile'], drawings[level][-1])
            raw = gzip.decompress(tiles[level])
            self.assertEqual(encode(*decode(raw), *HEADER.unpack_from(raw)[3:]), raw)

    def test_facility_tops_respect_openings_and_stairs(self):
        details = facility_outlines(PAGE)
        self.assertEqual(details, json.loads((PAGE / 'facility-cells.json').read_bytes()))
        for plan in json.loads((PAGE / 'facility-floors.json').read_bytes())['floors']:
            level = plan['id']
            patch = details[level]
            walls = sh.union_all(sh.polygons(np.reshape(plan['walls'] + patch['walls'], (-1, 4, 2)) * 100))
            doors = sh.linestrings(np.reshape(plan['doors'] + patch['doors'], (-1, 2, 2)) * 100)
            stairs = sh.polygons(np.reshape(plan['stairs'], (-1, 3, 2)) * 100)
            if level.startswith('11-'):
                self.assertLessEqual(sh.length(sh.intersection(doors, walls)).max(), 100, level)
            for cell in patch['cells']:
                outer, *holes = [np.reshape(r, (-1, 2)) for r in cell['rings']]
                top = sh.Polygon(outer, holes)
                self.assertEqual(top.intersection(walls).area, 0, level)
                self.assertEqual(top.intersection(sh.union_all(stairs)).area, 0, level)
                self.assertEqual(top.intersection(sh.union_all(doors)).length, 0, level)

    def test_only_reviewed_horizontal_finishes_can_be_adjusted(self):
        source, expected = triangle(), triangle(0xf7f7f5)
        patch = {'1': digest(source)}
        actual, _, report = reconcile('1', source, expected, patch)
        np.testing.assert_array_equal(actual, decode(expected)[0])
        self.assertEqual(report['restored'], 1)
        with self.assertRaisesRegex(ValueError, 'unreviewed'):
            reconcile('2', source, expected, patch)
        for other in (triangle(0xdeded9), triangle(0xbdd5c9), triangle(0x9ecbf1),
                      triangle(height=26), triangle(labels=b'[["07-252",0,0,0]]')):
            with self.assertRaises(ValueError):
                reconcile('1', source, other, patch)
            with self.assertRaises(ValueError):
                reconcile('1', other, source, {'1': digest(other)})

    def test_scoped_patch_validation(self):
        path = self.root / DEFAULT.name
        change = self.patches['walls'][0]
        for update in ({'floor': '2'}, {'level': 694}, {'kind': 'box'}, {'enabled': 1},
                       {'elements': []}, {'id': self.patches['walls'][1]['id']}):
            path.write_text(json.dumps({**self.patches, 'walls': [change | update, *self.patches['walls'][1:]]}))
            with self.assertRaises(ValueError):
                read_patches(path, self.pin['sha256'], self.model)
        with self.assertRaises(ValueError):
            read_patches(DEFAULT, 'wrong-source', self.model)
        path.write_text(json.dumps({**self.patches, 'walls': [change | {'enabled': False}]}))
        self.assertEqual(changed_floors(self.patches, read_patches(path, self.pin['sha256'], self.model)), {'1', '2'})

    def test_wall_sections_cannot_fill_a_room_threshold_or_stair(self):
        plate = sh.box(0, 0, 1000, 1000)
        wall = sh.box(-100, 100, 1100, 200)
        steps_and_doors = sh.box(300, 0, 500, 800)
        hall = sh.box(0, 0, 150, 500)
        office = sh.box(650, 0, 750, 500)
        added = add_section('test', wall, plate, sh.Polygon(), steps_and_doors, hall, office)
        self.assertEqual(added.area, 55000)
        self.assertTrue(plate.covers(added))
        for blocked in (steps_and_doors, hall, office):
            self.assertEqual(added.intersection(blocked).area, 0)
        with self.assertRaisesRegex(ValueError, 'no clear'):
            add_section('test', wall, plate, added, steps_and_doors, hall, office)

    def test_preview_isolation_picking_and_rollback(self):
        original, preview = self.root / 'before', self.root / 'preview'
        original.mkdir()
        for name in ['campus-exterior.bin', 'facility-cells.json', *(f'floor-details-{k}.bin' for k in FLOORS)]:
            shutil.copyfile(PAGE / name, original / name)
        shutil.copyfile(DEFAULT, original / DEFAULT.name)
        shutil.copytree(original, preview)
        tile = preview / 'floor-details-2.bin'
        drawings = build_tiles(None, public_tiles(self.pin))
        old = tile.read_bytes()
        raw = gzip.decompress(old)
        tile.write_bytes(gzip.compress(raw.replace(b'"rooms":', b'"changed":')))
        with self.assertRaisesRegex(ValueError, 'picking'):
            compare(original, preview, {'2'}, drawings)
        stairs = drawings['2'][0][:, 0, 3] == 0xbdd5c9
        index = next(3 * i for i in np.flatnonzero(stairs) if 3 * i not in payload(raw)['overhead'])
        tile.write_bytes(gzip.compress(raw.replace(b'"overhead":[', f'"overhead":[{index},'.encode())))
        with self.assertRaisesRegex(ValueError, 'non-wall'):
            compare(original, preview, {'2'}, drawings)
        # A different vertex can be reviewed only on the named floor.
        tile.write_bytes(gzip.compress(raw[:24] + bytes([raw[24] ^ 1]) + raw[25:]))
        with self.assertRaisesRegex(ValueError, 'outside'):
            compare(original, preview, {'1'}, drawings)
        result = compare(original, preview, {'2'}, drawings)
        self.assertEqual((original / tile.name).read_bytes(), old)
        apply_changes(original, preview, result, original / DEFAULT.name)
        self.assertEqual((preview / 'previous' / tile.name).read_bytes(), old)
        self.assertEqual((original / tile.name).read_bytes(), tile.read_bytes())
        with self.assertRaisesRegex(ValueError, 'changed during'):
            apply_changes(original, preview, result, original / DEFAULT.name)


if __name__ == '__main__':
    unittest.main()
