"""Offline build checks. No private model or exporter checkout required."""
import gzip
from importlib import import_module
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from zipfile import ZipFile

import numpy as np
import shapely as sh

from door_display import panel_corners, room_opening
from entrance_surfaces import corridor_posts, post_outline
from facility_rooms import facility_outlines, polygon
from floor_details import EMBEDDED_COLUMNS, drawing_xy, rings, slab_top
from lower_levels import SLAB, library, lower_numbers, medical, surfaces, treads
from floor_patches import DEFAULT, apply_changes, changed_floors, compare, payload, read_patches
from floor_tiles import HEADER, PAGE, build_tiles, decode, digest, encode, public_tiles, reconcile
from room_master import FLOORS
from room_walls import add_section
from stair_walls import stair_enclosure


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

    def cutaway(self, floor):
        data = gzip.decompress((PAGE / f'floor-details-{floor}.bin').read_bytes())
        length = int.from_bytes(data[:4], 'little')
        faces, _ = decode(data[4:4 + length])
        return faces[:HEADER.unpack_from(data, 4)[3] // 3], payload(data)

    def test_rotunda_arcs_meet_the_returns_without_filling_the_stair(self):
        tiles = public_tiles(self.pin)
        for level, y in zip('1234', [1000, 4400, 7400, 10400]):
            faces, meta = self.cutaway(level)
            walls = slab_top(faces[faces[:, 0, 3] == 0xdeded9], y + 610)
            for radius, start, end in [(6370, -21, 68), (6370, 100, 228), (4070, 100, 206)]:
                if radius == 4070 and level == '1':
                    continue
                angles = np.deg2rad(np.arange(start, end + 1))
                line = sh.LineString(np.column_stack((-23760 + radius * np.cos(angles),
                                                      -8890 + radius * np.sin(angles))))
                self.assertTrue(walls.buffer(1).covers(line), (level, radius, start))
            self.assertFalse(sh.contains_xy(walls, -29000, -8890))
            if level == '4':
                # Keep the well enclosed where there is no landing.
                self.assertTrue(sh.contains_xy(walls, -25190, -2920))
                self.assertTrue(sh.contains_xy(walls, -24780, -4680))
                continue
            tile = gzip.decompress(tiles[level])
            visitor = decode(tile)[0][:HEADER.unpack_from(tile)[4] // 3]
            visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, meta['overhead'])]
            base = -1000 if level == '1' else y
            walls = walls.union(slab_top(visitor[visitor[:, 0, 3] == 0xdeded9], y + 610 - base))
            angles = np.deg2rad(np.arange(98, 212))
            run = sh.LineString(np.column_stack((-23760 + 5200 * np.cos(angles), -8890 + 5200 * np.sin(angles))))
            self.assertGreater(run.distance(walls), 800, level)

    def test_ground_wall_returns_and_closed_facade_bays(self):
        faces, _ = self.cutaway('1')
        wall = slab_top(faces[faces[:, 0, 3] == 0xdeded9], 610)
        self.assertTrue(wall.covers(sh.LineString([(38900, 154761), (42350, 153757)])))
        self.assertTrue(wall.covers(sh.LineString([(39700, 161229), (44100, 159949)])))
        for x, z in [(38620, 155400), (39250, 157720), (38650, 156050),  # 03-011
                     (34704, -38000), (34960, -37110)]:  # 07-100
            self.assertTrue(sh.contains_xy(wall, x, z), (x, z))
        self.assertFalse(sh.contains_xy(wall, 35030, -38110))

    def test_deep_vestibule_uses_leaf_width_and_leaves_both_approaches_clear(self):
        q = np.array([[0, 0], [999, 0], [999, 925], [0, 925]])
        door = dict(footprintFeet=(q / 304.8).tolist(), normalFeet=[-1, 0])
        np.testing.assert_equal(panel_corners(door, q), np.roll(q, -1, axis=0))
        np.testing.assert_equal(panel_corners(dict(door, normalFeet=[0, 1]), q), q)
        data = gzip.decompress((PAGE / 'floor-details-2.bin').read_bytes())
        n = HEADER.unpack_from(data, 4)[1]
        points = np.frombuffer(data, '<i4', n * 4, 4 + HEADER.size).reshape(4, n).T
        frames = points[payload(data)['passageDoors']['indices']].reshape(-1, 3, 4)
        blue = slab_top(frames[frames[:, 0, 3] == 0x9ecbf1], 5000)
        centre = np.array([-11688, 31706])
        for sign in [-1, 1]:
            self.assertTrue(blue.contains(sh.Point(centre + sign * np.array([355, -103]))))
            self.assertFalse(blue.contains(sh.Point(centre + sign * np.array([84, 288]))))
        faces, _ = self.cutaway('2')
        wall = slab_top(faces[faces[:, 0, 3] == 0xdeded9], 5010)
        self.assertGreater(wall.distance(sh.Point(centre)), 450)
        for x, z in [(-12420, 31910), (-11100, 31600)]:
            self.assertTrue(sh.contains_xy(wall, x, z))

    def combined_cutaway(self, level, base):
        detail, meta = self.cutaway(level)
        tile = gzip.decompress(public_tiles(self.pin)[level])
        visitor = decode(tile)[0][:HEADER.unpack_from(tile)[4] // 3]
        visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, meta['overhead'])]
        visitor[:, :, 1] += base
        return np.vstack([visitor, detail])

    def test_boxed_post_has_no_projected_doors_on_any_floor(self):
        for level, base in [('2', 4400), ('3', 7400), ('4', 10400)]:
            faces = self.combined_cutaway(level, base)
            blue = slab_top(faces[faces[:, 0, 3] == 0x83b9eb], base + 610)
            wall = slab_top(faces[faces[:, 0, 3] == 0xdeded9], base + 610)
            self.assertFalse(blue.intersects(sh.box(-11350, 30900, -10700, 32100)), level)
            self.assertTrue(wall.covers(sh.LineString([(-11150, 31140), (-10920, 31900)])), level)
            self.assertTrue(wall.covers(sh.Point(-10590, 31380)), level)
            self.assertGreater(wall.distance(sh.Point(-11688, 31706)), 380, level)

    def test_04_245_has_one_continuous_facade_up_to_the_exterior_door(self):
        faces = self.combined_cutaway('2', 4400)
        blue = slab_top(faces[faces[:, 0, 3] == 0x83b9eb], 5010)
        wall = slab_top(faces[faces[:, 0, 3] == 0xdeded9], 5010)
        # Both stepped casings and the real doors beyond them.
        self.assertTrue(wall.covers(sh.LineString([(-11221, 30890), (-10015, 35030)])))
        self.assertTrue(wall.covers(sh.LineString([(-10066, 33900), (-9860, 34610)])))
        self.assertTrue(wall.covers(sh.Point(-11628, 28611)))
        for x, z in [(-11688, 31706), (-10894, 34594), (-9678, 36060)]:
            self.assertGreater(wall.distance(sh.Point(x, z)), 400)
        self.assertTrue(sh.contains_xy(blue, -9678, 36060))

    def test_04_s202_guard_leaves_both_flights_open(self):
        detail, _ = self.cutaway('2')
        rail = slab_top(detail[detail[:, 0, 3] == 0x305465], 5500)
        self.assertGreater(rail.distance(sh.Point(-12767, 39060)), 600)
        # The upper flight immediately beside 04-246 still opens onto Floor 2.
        entrance = sh.LineString([(-14962, 35992), (-14620, 37164)])
        self.assertGreater(rail.distance(entrance), 50)

    def test_06_352_has_a_continuous_top_across_both_equipment_recesses(self):
        faces, _ = self.cutaway('3')
        finish = slab_top(faces[faces[:, 0, 3] == 0xffdb95], 9700)
        self.assertTrue(finish.covers(sh.LineString([(-31000, 134200), (-27800, 134800)])))
        self.assertFalse(sh.contains_xy(finish, -26000, 134800))

    def test_first_nations_gallery_has_one_continuous_curved_wall(self):
        faces = self.combined_cutaway('1', -1000)
        wall = slab_top(faces[faces[:, 0, 3] == 0xdeded9], -390)
        bay = wall.intersection(sh.box(26500, -81800, 31000, -75000))
        self.assertEqual(bay.geom_type, 'Polygon')
        self.assertFalse(bay.interiors)
        # Across the crown of the 250 mm wall and along both shoulders.
        width = bay.intersection(sh.LineString([(27000, -78365), (29000, -78365)])).length
        self.assertAlmostEqual(width, 250, delta=3)
        for point in [(28510, -79980), (28050, -79480), (27740, -78365), (28050, -77250),
                      (28660, -76598), (29325, -76280), (29950, -76205)]:
            self.assertTrue(bay.covers(sh.Point(point).buffer(80)), point)

    def test_09_260_passes_through_both_doors_beside_09_267(self):
        entries = json.loads((PAGE / 'approaches.json').read_bytes())['candidates']
        entry, = [e for e in entries if e['room'] == '09-260']
        faces = self.combined_cutaway('1', -1000)
        doors = slab_top(faces[faces[:, 0, 3] == 0x83b9eb], -390)
        walls = slab_top(faces[faces[:, 0, 3] == 0xdeded9], -390)
        line = sh.LineString(np.array([[entry['x'], entry['z']], *entry['via']]) * 1000)
        for centre in [(75591, -86660), (83972, -89115)]:
            self.assertTrue(doors.contains(sh.Point(centre)))
            self.assertLess(line.distance(sh.Point(centre)), 1)
        self.assertGreater(line.distance(walls), 600)
        # Preserve the separate stair doors and the landing to the lower floor.
        for centre in [(74323, -89922), (82492, -90804)]:
            self.assertTrue(doors.contains(sh.Point(centre)))
            self.assertGreater(walls.distance(sh.Point(centre)), 440)
        self.assertTrue(walls.contains(sh.Point(75000, -88200)))
        self.assertTrue(walls.contains(sh.Point(83500, -90920)))
        self.assertGreater(walls.distance(sh.LineString([(75856, -90473), (73706, -89843)])), 400)

    def test_each_exterior_path_clears_the_walls_and_ends_in_an_opening(self):
        # The four original controls include the interior vestibule 07-211.
        # Only exterior sills participate in the working network.
        controls = json.loads((PAGE / 'entrances.json').read_bytes())['candidates']
        self.assertEqual([e['room'] for e in controls if 'sill' not in e], ['07-211'])
        entries = [e for e in controls if 'sill' in e]
        entries.extend(json.loads((PAGE / 'approaches.json').read_bytes())['candidates'])
        self.assertEqual(len(entries), 27)
        levels = {'B': -2200, '1': -1000, '2': 4400, '3': 7400}
        self.assertEqual({e['floor'] for e in entries}, set(levels))
        for level, base in levels.items():
            faces = self.combined_cutaway(level, base)
            # Check the entire indoor approach, including the optional
            # jambs. A line can hit the correct sill through a partition.
            data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            count = HEADER.unpack_from(data, 4)[1]
            points = np.frombuffer(data, '<i4', count * 4, 4 + HEADER.size).reshape(4, count).T
            frames = points[payload(data)['passageDoors']['indices']].reshape(-1, 3, 4)
            grey = np.vstack([group[group[:, 0, 3] == 0xdeded9] for group in (faces, frames)])
            walls_by_height = {}
            for entry in entries:
                if entry['floor'] != level:
                    continue
                x, z = np.rint(np.array(entry['via'][entry['sill'] - 1]) * 1000)
                y = round(entry['height'] * 1000)
                line = sh.LineString(np.array([[entry['x'], entry['z']], *entry['via'][:entry['sill']]]) * 1000)
                if y not in walls_by_height:
                    walls_by_height[y] = slab_top(grey, y + 610).union(slab_top(grey, y + 600))
                self.assertGreater(line.distance(walls_by_height[y]), 400, entry['room'])
                # Include the existing flat sill on the optional passage switch.
                local = faces[(np.abs(faces[:, :, 0].mean(1) - x) < 3000)
                              & (np.abs(faces[:, :, 2].mean(1) - z) < 3000)]
                panels = slab_top(local[local[:, 0, 3] == 0x83b9eb], y + 610)
                sill_height = 43 if entry['room'] == '07-276' else 25
                sills = slab_top(local[local[:, 0, 3] == 0x9ecbf1], y + sill_height)
                walls = slab_top(local[local[:, 0, 3] == 0xdeded9], y + 610)
                self.assertTrue(sh.contains_xy(panels.union(sills), x, z), entry['room'])
                self.assertFalse(sh.contains_xy(walls, x, z), entry['room'])

    def test_dining_spiral_retains_both_flights_at_the_second_floor_opening(self):
        detail, meta = self.cutaway('2')
        tile = decode(gzip.decompress(public_tiles(self.pin)['2']))[0]

        def at_well(faces, colours):
            x, z = faces[:, :, [0, 2]].mean(axis=1).T
            return ((49000 < x) & (x < 54500) & (79000 < z) & (z < 84000)
                    & np.isin(faces[:, 0, 3], colours))

        upper = at_well(tile, [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9])
        self.assertFalse(upper[np.asarray(meta['overhead']) // 3].any())
        tops = tile[upper & (np.ptp(tile[:, :, 1], axis=1) == 0), 0, 1]
        self.assertTrue(set(range(325, 7476, 325)).issubset(tops))
        incoming = detail[at_well(detail, [0xbcd7d0, 0x90b6ae]), 0, 1]
        self.assertEqual(set(incoming), {round(i * 4400 / 17) for i in range(18)})
        self.assertTrue(at_well(detail, [0x305465]).any())
        for level, first in [('2', 1), ('3', 10), ('4', 19)]:
            faces, _ = self.cutaway(level)
            risers = faces[at_well(faces, [0xa8bbb1, 0x9fb3a9]), :, 1]
            self.assertTrue((np.ptp(risers, axis=1) == 275).all())
            self.assertCountEqual(risers.min(axis=1), [4400 + 325 * i for i in range(first, 23)] * 2)

    def test_passage_doors_preserve_stairs_and_staff_circulation(self):
        records = {name: dict(name=name, circulation=name == 'Hall', stair=name == 'Steps')
                   for name in ['Hall', 'Circulation', 'Office', 'Steps', 'Vestibule']}
        for pair, room in [(('Hall', 'Circulation'), False), (('Office', 'Hall'), True),
                           (('Hall', 'Vestibule'), False), (('Office', 'Steps'), False)]:
            self.assertEqual(room_opening(dict(state='connected', roomKeys=pair), records), room)
        self.assertFalse(room_opening(dict(state='unmatched', roomKeys=['Office']), records))

    def test_model_projection_rounds_to_mm_and_can_transform_whole_shapes(self):
        alignment = dict(originGeographic=[-122, 54], projectionLatitude=54)
        shape = sh.transform(sh.box(0, 0, 1000, 1000), lambda xy: drawing_xy(xy, alignment))
        self.assertEqual(shape.bounds, (0, 0, 999, 999))

    def test_post_faces_follow_the_door_and_fit_beside_a_diagonal_walk(self):
        post = sh.Point(0, 0).buffer(200)
        door = sh.box(230, -50, 1200, 50)
        square = post_outline(post, door, sh.STRtree([]))
        self.assertTrue(square.equals(sh.box(-200, -200, 200, 200)))
        self.assertEqual(sh.get_precision(square), 0)
        walk = sh.LineString([(0, 380), (380, 0)])
        self.assertTrue(walk.intersects(square))
        compact = post_outline(post, door, sh.STRtree([walk]))
        self.assertTrue(compact.equals(sh.box(-170, -170, 170, 170)))
        self.assertGreater(compact.distance(walk), 10)
        self.assertTrue(post_outline(compact, door, sh.STRtree([])).equals(compact))

    def test_post_parts_only_join_across_a_measured_wall(self):
        post = sh.Point(0, 0).buffer(200)
        wall = sh.box(-300, -35, 300, 35)
        parts = sh.STRtree([post.difference(wall)])
        doors = sh.STRtree([sh.box(230, -50, 1200, 50)])
        support = sh.box(-500, -500, 1300, 500)
        for cuts, joined in [([], False), ([wall], True)]:
            shape, = corridor_posts(parts, sh.STRtree(cuts), doors, support, sh.STRtree([]))
            self.assertEqual(shape.contains(sh.Point(0, 0)), joined)
            self.assertFalse(shape.intersects(doors.geometries[0]))

    def test_shaft_returns_follow_served_slabs_and_leave_each_lobby_open(self):
        for level, h in [('1', 0), ('2', 4400), ('3', 7400), ('4', 10400)]:
            faces, _ = self.cutaway(level)
            walls = faces[faces[:, 0, 3] == 0xdeded9]
            split = 1000 if level == '1' else h
            stops = [
                (split, (-30980, -19533), (-28013, -17977)),
                (split, (-4455, -72054), (-1258, -74058)),
                (split, (2627, -168906), (4760, -171258)),
                (split, (22005, -162590), (21088, -160155)),
                (h, (54120, -32864), (51613, -34589)),
            ]
            if level in ('1', '2'):
                stops.append((-1000 if level == '1' else h, (54742, -82616), (55869, -84027)))
            if level != '4':
                stops.append((h, (53507, 18175), (51201, 16393)))
                stops.append((0, (8835, 103672), (9109, 100671)) if level == '1' else
                             (9100 if level == '3' else h, (10139, 101644), (7587, 103286)))
            by_height = {y: slab_top(walls, y + 610) for y in {stop[0] for stop in stops}}
            for y, jamb, lobby in stops:
                with self.subTest(level=level, stop=jamb):
                    self.assertTrue(by_height[y].covers(sh.Point(jamb)))
                    self.assertFalse(by_height[y].covers(sh.Point(lobby)))

    def test_flat_sills_and_framed_doors_have_clear_openings_at_the_bridge_and_vestibules(self):
        for level, y, centres in [
            ('2', 4400, [(-38942, -17865), (-37002, -17390), (-6989, -75680)]),
            ('3', 7400, [(49353, 15853)]),
        ]:
            faces, meta = self.cutaway(level)
            tile = decode(gzip.decompress(public_tiles(self.pin)[level]))[0]
            active = np.delete(tile, np.asarray(meta['overhead'], dtype=int) // 3, axis=0)
            active[:, :, 1] += y
            common = np.vstack([active, faces])
            walls = slab_top(common[common[:, 0, 3] == 0xdeded9], y + 610)
            sills = slab_top(common[common[:, 0, 3] == 0x9ecbf1], y + 25)
            data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            n = HEADER.unpack_from(data, 4)[1]
            points = np.frombuffer(data, '<i4', n * 4, HEADER.size + 4).reshape(4, n).T
            frames = points[meta['passageDoors']['indices']].reshape(-1, 3, 4)
            blue = slab_top(frames[frames[:, 0, 3] == 0x9ecbf1], y + 610)
            for centre in centres:
                point = sh.Point(centre)
                self.assertTrue(sills.contains(point), centre)
                self.assertTrue(blue.contains(point), centre)
                self.assertGreater(walls.distance(point), 440, centre)

    def test_framed_passages_keep_their_clear_span_and_wall_ends(self):
        # The two sides of 09-235-1 belong to different walls. The deep
        # 10-1300 sill needs its own source position, 212 mm off centre.
        data = gzip.decompress((PAGE / 'floor-details-1.bin').read_bytes())
        n = HEADER.unpack_from(data, 4)[1]
        points = np.frombuffer(data, '<i4', n * 4, 4 + HEADER.size).reshape(4, n).T
        ids = payload(data)['passageDoors']['indices']
        faces = points[ids].reshape(-1, 3, 4)
        for h, a, b in [(-400, (37867, -83155), (38861, -83541)),
                        (1600, (10872, -153896), (12512, -154374))]:
            line = sh.LineString([a, b])
            walls = slab_top(faces[faces[:, 0, 3] == 0xdeded9], h)
            panels = slab_top(faces[faces[:, 0, 3] == 0x9ecbf1], h)
            self.assertTrue(panels.buffer(3).covers(line))
            self.assertLess(walls.intersection(line).length, 5)
            for point in [a, b]:
                self.assertLess(walls.distance(sh.Point(point)), 4)
            # The two polygon boundaries round independently to integer mm.
            self.assertTrue(walls.disjoint(panels.buffer(-2)))

    def test_structures_follow_their_first_visible_floor(self):
        for level in FLOORS:
            faces, _ = self.cutaway(level)
            walk = faces[(faces[:, 0, 3] == 0xb6cfd9) & (faces[:, :, 2].max(axis=1) < 35000)]
            glass = faces[faces[:, 0, 3] == 0x60959e]
            if level in ('B', '1'):
                self.assertFalse(len(walk) or len(glass))
            else:
                self.assertEqual(walk[:, :, 1].max(), 7962)
                for light in (glass[glass[:, 0, 0] < 23000], glass[glass[:, 0, 0] > 23000]):
                    self.assertEqual(set(light[:, :, 1].flat), {4400, 7200})
                frame = slab_top(faces[faces[:, 0, 3] == 0x557e8c], {'2': 5022, '3': 8022, '4': 11022}[level])
                # Both bridge frames and the two lift backs persist.
                # Only Floor 2 cuts the McCaffray stair curtain wall.
                bounds = [part.bounds for part in sh.get_parts(frame)]
                self.assertCountEqual([b for b in bounds if b[3] < -140000], [
                    (3907, -177863, 18404, -175322), (-2964, -157103, 23787, -148801),
                    (2828, -168924, 4606, -168267), (19175, -163065, 21548, -162243),
                ])
                self.assertEqual([b for b in bounds if b[3] >= -140000],
                                 [(36873, 116953, 43907, 123262)] if level == '2' else [])
            self.assertEqual(slab_top(faces, 12300).covers(sh.Point(-50000, 120000)), level == '4')

    def test_theatre_entries_keep_five_clear_openings_and_two_independent_inner_panels(self):
        faces, meta = self.cutaway('1')
        data = gzip.decompress((PAGE / 'floor-details-1.bin').read_bytes())
        n = HEADER.unpack_from(data, 4)[1]
        vertices = np.frombuffer(data, '<i4', n * 4, HEADER.size + 4).reshape(4, n).T
        frames = meta['passageDoors']
        panels = vertices[frames['indices']].reshape(-1, 3, 4)
        outer = panels[:frames['joinedEnd'] // 3]
        inner = panels[frames['joinedEnd'] // 3:]
        for height, points in [(-390, [(36972, -85697), (45942, -89181), (54437, -78695), (38655, -74106)]),
                               (610, [(5608, 91126), (-7613, 45686)])]:
            blue = slab_top(inner[inner[:, 0, 3] == 0x9ecbf1], height)
            for point in points:
                self.assertTrue(blue.contains(sh.Point(point)), point)
        walls = slab_top(faces[faces[:, 0, 3] == 0xdeded9], -390)
        for part, height, points in [(outer, -400, [(20860, -56320), (34080, -60170)]),
                                     (inner, -390, [(21500, -54190), (34700, -58040)])]:
            blue = slab_top(part[part[:, 0, 3] == 0x9ecbf1], height)
            walls = walls.union(slab_top(part[part[:, 0, 3] == 0xdeded9], height))
            for point in points:
                self.assertTrue(blue.contains(sh.Point(point)))
                self.assertGreater(walls.distance(sh.Point(point)), 490)
        # The fifth door goes to the control room. It remains a flat room sill.
        self.assertGreater(walls.distance(sh.Point(22280, -56035)), 490)
        tile = gzip.decompress(public_tiles(self.pin)['1'])
        sills = decode(tile)[0][np.array(meta['roomDoors']) // 3]
        self.assertTrue(slab_top(sills, 25).contains(sh.Point(22280, -56035)))

    def test_stair_walls_follow_local_slabs_and_leave_both_entrances_open(self):
        for level, checks in [
            ('1', [(-1000, [(36740, -66036), (77989, -90186)]),
                   (0, [(-15727, 36048), (-12150, 39900), (48271, 19312), (50633, 25120)]),
                   (1000, [(19643, -193120), (-16920, -107825)])]),
            ('2', [(4400, [(-12979, 35200), (-18060, 39899), (47052, 24587)])]),
            ('3', [(7400, [(-18016, 36667), (-18840, 38393)]), (9100, [(7064, 106637)])]),
            ('4', [(10400, [(19031, -195227), (54563, -43826)])]),
        ]:
            faces, _ = self.cutaway(level)
            masonry = faces[faces[:, 0, 3] == 0xdeded9]
            for h, points in checks:
                wall = slab_top(masonry, h + 610)
                for point in points:
                    self.assertTrue(wall.covers(sh.Point(point)), (level, point))
                if h != 0:
                    continue
                # The Plaza recess is closed up to the landing. The stair
                # approaches and both doors of 04-S102 and 05-S101 stay open.
                self.assertTrue(wall.covers(sh.Point(42100, 19500).buffer(1000)))
                for point in [(38537, 12338), (39750, 14000), (-11598, 35738),
                              (-19042, 37696), (47188, 25366), (49710, 26012)]:
                    self.assertGreater(wall.distance(sh.Point(point)), 450, point)

    def test_stair_enclosure_respects_treads_jambs_and_flat_or_raised_doors(self):
        def face(x, y, colour):
            return [[x, y, 0, colour], [x + 200, y, 0, colour], [x, y, 200, colour]]

        tops = np.array([face(0, 25, 0x9ecbf1), face(200, 610, 0x9ecbf1),
                         face(400, 150, 0xc8ded2), face(600, -150, 0x90b6ae),
                         face(800, 600, 0xf1f2f4), face(1000, 610, 0xdeded9)])
        tree = sh.STRtree(sh.polygons(tops[:, :, [0, 2]]))
        doors = sh.STRtree([sh.box(1200, 0, 1500, 200)])
        post = sh.box(1500, 0, 1700, 200)
        wall = stair_enclosure([sh.box(0, 0, 2000, 200)], 0, tops, tree, doors, [post])
        self.assertEqual(wall.area, 6 * 20000 + 300 * 200)
        for x in (0, 200, 400, 600, 800, 1000, 1200, 1500):
            self.assertFalse(wall.covers(sh.Point(x + 50, 50)))
        self.assertTrue(wall.covers(sh.Point(1800, 50)))

    def test_stair_paint_stops_at_the_09_well_and_keeps_the_intermediate_landing(self):
        upper, _ = self.cutaway('2')
        paint = slab_top(upper[upper[:, 0, 3] == 0xdcebf2], 4426)
        deck = decode(gzip.decompress(public_tiles(self.pin)['2']))[0]
        plate = slab_top(deck[deck[:, 0, 3] == 0xf7f7f5], 5)
        well, = (sh.Polygon(r) for p in sh.get_parts(plate) for r in p.interiors
                 if sh.Polygon(r).contains(sh.Point(38400, -65100)))
        self.assertTrue(paint.disjoint(well.buffer(-2)))
        self.assertGreater(paint.intersection(well.buffer(250)).area, 1000000)
        landing = slab_top(upper[upper[:, 0, 3] == 0xbcd7d0], 3000).intersection(well)
        self.assertTrue(landing.contains(sh.Point(38400, -65100)))
        self.assertGreater(landing.area, 4100000)

    def test_first_floor_landings_hall_and_partitions(self):
        faces, details = self.cutaway('1')
        hall = slab_top(faces[faces[:, 0, 3] == 0xdfb6bd], 25)
        self.assertAlmostEqual(hall.area / 1e6, 14.401, places=3)
        self.assertTrue(hall.contains(sh.Point(22200, 1000)))
        landing = slab_top(faces, 2779)
        self.assertTrue(landing.covers(sh.Point(54500, -42500)))
        self.assertTrue(slab_top(faces, 610).covers(sh.Point(34176, -40112)))
        tops = slab_top(faces[np.isin(faces[:, 0, 3], [0xc9b9ed, 0xffdb95])], 600)
        for x, z in EMBEDDED_COLUMNS:
            self.assertFalse(tops.contains(sh.Point(x, z)))
            for dx in (-200, 200):
                point = sh.Point(x + dx, z)
                self.assertTrue(tops.contains(point))
                self.assertEqual(sum(sh.Polygon(np.reshape(shape[0], (-1, 2))).contains(point)
                                     for _, y, _, _, shape in details['cells'] if y == 1600), 1)

    def test_ground_posts_and_seminar_divider(self):
        faces, data = self.cutaway('1')
        # Square the post at 07-750 and leave both leaves of the door clear.
        posts = slab_top(faces[faces[:, 0, 3] == 0xdeded9], 610)
        self.assertTrue(posts.contains(sh.Point(11980, 11508)))
        self.assertTrue(posts.contains(sh.Point(11918, 11817)))
        self.assertGreater(posts.distance(sh.Point(12446, 12748)), 880)
        # The wall once split this post into two disconnected crescents.
        self.assertTrue(posts.contains(sh.Point(419, 35706)))
        bridge, _ = self.cutaway('3')
        casing = slab_top(bridge[bridge[:, 0, 3] == 0xdeded9], 8010)
        self.assertTrue(casing.contains(sh.Point(50098, 14545)))
        paint = slab_top(faces[faces[:, 0, 3] == 0xdcebf2], 26)
        for point in [(-15129, -53400), (-13733, -48604), (-12336, -43806),
                      (-8143, -29424), (237, -649), (1630, 4150), (3029, 8942), (4425, 13737)]:
            self.assertTrue(paint.covers(sh.Point(point)), point)
        a = sh.Polygon(np.reshape(data['rooms']['07-172'][1][0], (-1, 2)))
        b = sh.Polygon(np.reshape(data['cells'][157][4][0], (-1, 2)))
        self.assertTrue(a.boundary.covers(sh.LineString([(-19808, -39273), (-14874, -22326)])))
        self.assertTrue(b.boundary.covers(sh.LineString([(-14833, -22182), (-12571, -14414)])))
        self.assertAlmostEqual(a.distance(b), 150, delta=2)
        self.assertTrue(a.contains(sh.Point(-18182, -37668)))
        self.assertTrue(b.contains(sh.Point(-12601, -18486)))
        upper, _ = self.cutaway('2')
        self.assertTrue(slab_top(upper[upper[:, 0, 3] == 0xdcebf2], 4426).covers(sh.Point(50098, 14545)))

    def test_room_picks_exclude_floor_paint_below_raised_rooms(self):
        from vestibules import polygon
        for level, count in zip(FLOORS, (1, 36, 33, 26, 22), strict=True):
            _, data = self.cutaway(level)
            covered = set(data['coveredCells'])
            self.assertEqual(len(covered), count)
            visible = [(row[0], polygon(row[1])) for row in data['rooms'].values()]
            visible.extend((y, polygon(r)) for i, (_, y, _, _, r) in enumerate(data['cells'])
                           if i not in covered)
            for y, lower in visible:
                if y % 100 != 25:
                    continue
                above = [s for h, s in visible if h > y and s.intersects(lower)]
                if above:
                    overlap = lower.intersection(sh.union_all(above))
                    self.assertLess(overlap.area, .01 * lower.area, (level, y, lower.bounds))
            if level == '1':
                self.assertEqual(data['rooms']['04-S102'][0], 1600)
                self.assertTrue(polygon(data['cells'][166][-1]).contains(sh.Point(-14465, -118675)))
            if level == '3':
                self.assertIn(65, covered)
                self.assertEqual(data['rooms']['06-397'][0], 2300)

    def test_both_lobby_views_use_the_complete_stair_behind_the_exterior(self):
        faces, data = self.cutaway('3')
        depth = data['depth'] // 3
        self.assertGreater(depth, 0)
        self.assertTrue((faces[:depth, :, 3] == 0).all())
        self.assertEqual(set(faces[:depth, :, 1].flat), {4390, 9090})
        stairs = faces[depth:depth + 528]
        lower, _ = decode(gzip.decompress(public_tiles(self.pin)['2']))
        x, z = lower[:, :, [0, 2]].mean(axis=1).T
        expected = lower[(np.hypot(x - 9700, z - 105400) < 4500)
                         & np.isin(lower[:, 0, 3], [0xc8ded2, 0xbdd5c9, 0xa8bbb1, 0x9fb3a9])]
        expected[:, :, 1] += 4400
        self.assertTrue(np.array_equal(expected, stairs))
        self.assertTrue({6626, 6874, 7121, 7368, 7616}.issubset(set(stairs[:, :, 1].flat)))

    def test_glass_frame_is_clear_of_the_opaque_caps(self):
        for floor, height in zip('1234', [1000, 4400, 7400, 10400]):
            faces, _ = self.cutaway(floor)
            frame = faces[faces[:, 0, 3] == 0x557e8c]
            self.assertEqual(set(frame[:, :, 1].flat), {height + 622})
            self.assertEqual(faces[faces[:, 0, 3] == 0x8bbac7, :, 1].max(), height + 622)

    def test_lab_divider_atrium_and_washroom_fronts(self):
        faces, data = self.cutaway('1')
        paint = slab_top(faces[faces[:, 0, 3] == 0xdcebf2], 1026)
        for point in [(13635, -160931), (5561, -161702), (11961, -166685),
                      (6644, -171381), (13081, -177077), (-5450, -164900),
                      (2640, -72900), (-19100, -165650), (110, -81135),
                      (-3210, -83600), (5050, -164610), (-6810, -159100)]:
            self.assertTrue(paint.covers(sh.Point(point)), point)

        def room(name):
            outer, *holes = [np.reshape(r, (-1, 2)) for r in data['rooms'][name][1]]
            return sh.Polygon(outer, holes)

        self.assertTrue(room('10-1310').contains(sh.Point(4726, -164580)))
        lab = room('10-1003')
        self.assertTrue(lab.covers(sh.Point(-5650, -164650)))
        self.assertTrue(lab.boundary.covers(sh.LineString([(-13823, -167217), (-16056, -159316)])))
        for a, b, gap in [('10-1003', '10-1032', 120), ('10-1034', '10-1040', 120),
                          ('08-104', '08-142', 150), ('08-103', '08-144', 150)]:
            self.assertAlmostEqual(room(a).distance(room(b)), gap, delta=2)
        self.assertEqual(len(room('10-1040').interiors), 1)

    def test_reviewed_joins_share_one_display_face_and_update_every_pick_ring(self):
        # Both ends of each approved chord, measured on the prior display.
        # Test the shipped packets without requiring private review files.
        chords = {
            '1': [
                ('07-507', (67699, 103917), (67583, 103518)),
                ('07-213', (-5370, 52857), (-5508, 52382)),
                ('07-172', (-11163, -39368), (-10937, -38592)),
                ('07-172', (-9767, -34571), (-9544, -33806)),
                ('07-249 07-252 07-253', (28079, 103696), (28188, 103317)),
                ('cell-157', (-5577, -20177), (-5354, -19411)),
                ('10-1506', (24462, -176174), (24250, -176895)),
                ('10-1524', (33864, -193161), (34621, -193381)),
                ('10-1532', (36419, -186680), (36630, -185957)),
                ('10-1504', (18048, -177545), (17911, -178017)),
                ('10-1008', (4374, -177948), (4260, -177547)),
            ],
            '2': [
                ('09-330 09-340', (70753, -75086), (70369, -74975)),
                ('09-330 09-340', (64518, -73272), (64135, -73161)),
            ],
            '4': [
                ('10-4574', (43110, -163693), (43326, -162950)),
                ('cell-34', (54780, -2520), (54936, -3074)),
            ],
        }
        for floor, rows in chords.items():
            faces, data = self.cutaway(floor)
            base = {'1': -1000, '2': 4400, '4': 10400}[floor]
            for names, a, b in rows:
                with self.subTest(floor=floor, names=names, start=a):
                    for name in names.split():
                        if name.startswith('cell-'):
                            _, y, _, _, rings = data['cells'][int(name[5:])]
                        else:
                            y, rings = data['rooms'][name][:2]
                        ring = sh.LinearRing(np.reshape(rings[0], (-1, 2)))
                        self.assertTrue(ring.covers(sh.LineString([a, b])))
                    # The top boundary has one triangle and its side has one
                    # quad, even for a suite with several selectable numbers.
                    same = faces[:, :, 1].max(axis=1) == y + base
                    xy = faces[same][:, :, [0, 2]]
                    edge = (xy == a).all(2).any(1) & (xy == b).all(2).any(1)
                    edges = faces[same][edge]
                    self.assertEqual(len(edges), 3)
                    self.assertEqual(np.sum(np.ptp(edges[:, :, 1], axis=1) == 0), 1)

    def test_lower_cutaways_match_numbers_shaft_markers_and_landings(self):
        faces, data = self.cutaway('B')
        lifts = json.loads((PAGE / 'floor-placement.json').read_bytes())['main']['B']['lifts']
        labels = json.loads((PAGE / 'model-numbers.json').read_bytes())['numbers']
        self.assertEqual([row for row in labels if row[0] == 'B' and row[1][:2] in ('05', '09')],
                         list(lower_numbers()))
        self.assertEqual(len(lifts), 3)
        raised = faces[(faces[:, 0, 3] == 0xdeded9) & (faces[:, :, 1] == SLAB + 610).all(1)]
        walls = sh.union_all(sh.polygons(raised[:, :, [0, 2]]), grid_size=1)
        for plan, total in [(library(), 17), (medical(), 46)]:
            self.assertEqual(len(plan.rooms), total)
            shapes = list(plan.rooms.values())
            for name, shape, y, anchor in surfaces(plan):
                self.assertEqual(data['rooms'][name], [y, rings(shape), anchor])
                self.assertTrue(shape.contains(sh.Point(anchor)))
            self.assertAlmostEqual(sum(s.area for s in shapes), sh.union_all(shapes).area)
            for shaft in plan.lifts:
                hits = [uncertain for _, x, _, z, uncertain in lifts
                        if plan.project(shaft).contains(sh.Point(x*1000, z*1000))]
                self.assertEqual(hits, [1])
            for gap, _ in plan.gaps:
                self.assertFalse(plan.project(gap.buffer(-.01)).intersects(walls))
            for name, room in plan.rooms.items():
                if not name.startswith('S'):
                    continue
                flights = [(step, height) for step, height in treads(plan) if room.covers(step)]
                self.assertGreater(len(flights), 15)
                self.assertEqual(sh.union_all([step for step, _ in flights], grid_size=.001).geom_type, 'Polygon')
                self.assertGreater(max(step.area for step, _ in flights), 1)

    def test_shipped_tiles_match_all_cutaways(self):
        tiles = public_tiles(self.pin)
        drawings = build_tiles(None, tiles)
        self.assertEqual(set(drawings), {*FLOORS, 'campus'})
        for level in FLOORS:
            data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
            self.assertEqual(payload(data)['tile'], drawings[level][-1])
            raw = gzip.decompress(tiles[level])
            self.assertEqual(encode(*decode(raw), *HEADER.unpack_from(raw)[3:]), raw)

    def test_shared_suite_points_require_the_reviewed_manual_mark_and_visible_top(self):
        script = import_module('prepare-room-numbers')
        with ZipFile(script.HERE / 'visitor.zip') as archive:
            floor = script.visitor_floor(archive, '1')
        numbers = [['1', '10-1046', -25243, 2600, -155790]]
        script.review_shared_suite(numbers, *floor)
        packet = json.loads((PAGE / 'model-numbers.json').read_bytes())
        self.assertEqual(numbers, [row for row in packet['numbers'] if row[1] in ('10-1042', '10-1046')])
        with self.assertRaisesRegex(ValueError, 'Recheck'):
            script.review_shared_suite(numbers, *floor)

    def test_facility_tops_respect_openings_and_stairs(self):
        details = facility_outlines(PAGE)
        crossings = {
            '14-1': [(-8350, 37000), (-8350, 37500)],
            '14-2': [(-7800, -18800), (8400, -18800)],
            '14-3': [(3750, 35000), (3750, 39500)],
            '11-1': [(-4250, 9550), (250, 9550)],
            '11-2': [(750, -16100), (750, -14100)],
        }
        self.assertEqual(details, json.loads((PAGE / 'facility-cells.json').read_bytes()))
        for level, patch in details.items():
            def shapes(name):
                return [polygon(shape['rings']) for shape in patch[name]]

            floor, walls, counters = (sh.union_all(shapes(name)) for name in ('floor', 'walls', 'counters'))
            doors = sh.linestrings(np.reshape(patch['doors'], (-1, 2, 2)))
            tops = np.array(patch['steps']['tops'])
            steps = sh.polygons(tops[:, 1:].reshape((-1, 4, 2)))
            # The north landing on Main is above the through passage.
            wells = sh.union_all(steps[tops[:, 0] <= 0])
            self.assertLess(floor.intersection(wells).area, 2000, level)
            # The floor goes under every wall, so none shows a gap at its foot.
            self.assertLess(walls.difference(floor.union(wells).buffer(5)).area, 1000, level)
            walk = floor.difference(sh.union_all([walls, counters]))
            self.assertTrue(walk.buffer(1).covers(sh.LineString(crossings[level])), level)
            # A door runs from one jamb to the other and through no wall.
            self.assertLessEqual(sh.length(sh.intersection(doors, walls)).max(), 100, level)
            solid = sh.union_all([walls, counters, *steps])
            for cell in patch['cells']:
                top = polygon(cell['rings'])
                self.assertLess(top.difference(floor).area, 5000, (level, cell['at']))
                self.assertLess(top.intersection(solid).area, 5000, (level, cell['at']))
                self.assertLess(top.intersection(sh.union_all(doors)).length, 20, (level, cell['at']))

    def test_facility_walls_meet_at_their_corners(self):
        for level, plan in json.loads((PAGE / 'facility-cells.json').read_bytes()).items():
            walls = sh.union_all([polygon(shape['rings']) for shape in plan['walls']])
            doors = sh.union_all(sh.linestrings(np.reshape(plan['doors'], (-1, 2, 2)))).buffer(150)
            # A slit between two walls is one that closing it by 3 cm from each side fills.
            slits = walls.buffer(30, join_style='mitre').buffer(-30, join_style='mitre').difference(walls.buffer(2))
            found = [p for p in sh.get_parts(slits.difference(doors)) if p.area > 2000]
            self.assertEqual([(round(p.centroid.x), round(p.centroid.y)) for p in found], [], level)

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
