"""Builder-only checks. Run python scripts/corridor/city_test.py in the scene environment."""

import unittest
from typing import ClassVar

import shapely as geo
from city import (
    FRAME,
    ORIGIN,
    SCALE,
    buried,
    check_water_retention,
    clip,
    link_years,
    mains,
    zone_polygons,
)


class ParcelYearTests(unittest.TestCase):
    lot = geo.box(0, 0, 40, 30)
    house = geo.box(5, 5, 15, 15)
    known: ClassVar = {"yr": 1968, "cat": "residential"}

    def years(self, shapes, parcels):
        rows = [{"year": None} for _ in shapes]
        link_years(rows, shapes, parcels, 2026)
        return [r["year"] for r in rows]

    def test_only_one_principal_improvement_gets_a_year(self):
        shed = geo.box(20, 10, 24, 14)
        parcels = [(self.lot, self.known)]
        self.assertEqual(self.years([shed, self.house], parcels), [None, 1968])
        self.assertEqual(self.years([shed], parcels), [None])
        other = geo.box(20, 10, 29, 19)
        self.assertEqual(self.years([self.house, other], parcels), [None, None])
        crossing = geo.box(30, 10, 55, 19)
        self.assertEqual(self.years([self.house, crossing], parcels), [None, None])

    def test_ambiguous_or_incomplete_parcels_never_qualify(self):
        qualified = (self.lot, self.known)
        for parcels in [
            [qualified, qualified],
            [qualified, (geo.box(0, 0, 8, 30), {})],
            [(geo.box(0, 0, 14, 30), self.known)],
            [(geo.box(0, 0, 4100, 30), self.known)],
            [(self.lot, {"yr": 1968, "cat": "vacant"})],
            [(self.lot, {"yr": 2027})],
            [(self.lot, {})],
        ]:
            self.assertEqual(self.years([self.house], parcels), [None])


class WaterRetentionTests(unittest.TestCase):
    def test_each_class_has_its_own_baseline_even_if_total_is_unchanged(self):
        other = {"kind": "water", "waterClass": "other"}
        for role in ("transmission", "distribution"):
            with self.subTest(role=role):
                section = {"kind": "water", "waterClass": role}
                previous = [section] * 85
                check_water_retention(previous, [section] * 68 + [other] * 17)
                for remaining in (67, 0):
                    current = [section] * remaining + [other] * (85 - remaining)
                    with self.assertRaisesRegex(ValueError, f"water {role}"):
                        check_water_retention(previous, current)

    def test_legacy_edition_does_not_imply_a_class_baseline(self):
        previous = [{"kind": "water"}] * 10
        current = [{"kind": "water", "waterClass": "distribution"}] * 10
        check_water_retention(previous, current)
        check_water_retention([], current)


class DepthTests(unittest.TestCase):
    line = geo.LineString([(0, 0), (100, 0)])
    manholes: ClassVar = {
        "A": (geo.Point(1, 0), 600.0),
        "B": (geo.Point(99, 0), 598.0),
        "far": (geo.Point(99, 6), 598.0),
    }
    row: ClassVar = {
        "US_MHID": "A",
        "DS_MHID": "B",
        "UpstreamInvert": 597.0,
        "DownstreamInvert": 594.0,
    }

    def test_depth_is_ground_less_invert_in_the_order_of_the_line(self):
        self.assertEqual(buried(self.line, self.row, self.manholes), [3, 4])
        self.assertEqual(buried(self.line.reverse(), self.row, self.manholes), [4, 3])

    def test_a_record_that_cannot_be_believed_gives_no_depth(self):
        for change in [
            {"US_MHID": None},
            {"DS_MHID": "missing"},
            {"DS_MHID": "far"},
            {"UpstreamInvert": None},
            {"UpstreamInvert": 599.8},  # 20 cm down
            {"DownstreamInvert": 580.0},  # 18 m down
            {"UpstreamInvert": 595.0, "DownstreamInvert": 596.0},  # uphill
        ]:
            with self.subTest(**change):
                row = {**self.row, **change}
                self.assertIsNone(buried(self.line, row, self.manholes))

    def test_a_clipped_main_keeps_the_depth_at_its_cut_end(self):
        line = geo.LineString([(3900, 0), (4100, 0)])
        wgs84 = geo.transform(line, lambda xy: xy / SCALE + ORIGIN)
        properties = {**self.row, "OBJECTID": 1, "Material": None, "NominalSize": 200}
        data = {
            "domains": {"Material": {}},
            "features": [
                {
                    "geometry": geo.geometry.mapping(wgs84),
                    "properties": {**properties, "CrossSectionShape": "CIR"},
                }
            ],
        }
        manholes = {
            "A": (geo.Point(3900, 0), 600.0),
            "B": (geo.Point(4100, 0), 598.0),
        }
        [main] = mains(data, "sanitary", 2026, manholes)
        self.assertEqual(main["path"], [[3900, 0], [4000, 0]])
        self.assertEqual(main["depth"], [3, 3.5])
        [main] = mains(data, "sanitary", 2026)
        self.assertNotIn("depth", main)


class GeometryTests(unittest.TestCase):
    def water_data(self, group, role, size):
        line = geo.LineString([(0, 0), (4100, 0), (4100, 100), (100, 100)])
        wgs84 = geo.transform(line, lambda xy: xy / SCALE + ORIGIN)
        return {
            "domains": {
                "material": {},
                "waterMainTypes": {"1": "Transmission Main", "2": "Distribution Main"},
            },
            "features": [
                {
                    "geometry": geo.geometry.mapping(wgs84),
                    "properties": {
                        "OBJECTID": 1,
                        "diameter": size,
                        "ASSETGROUP": group,
                        "ASSETTYPE": role,
                    },
                }
            ],
        }

    def test_water_roles_come_from_the_main_subtype_on_every_clipped_part(self):
        for group, role, size, expected in [
            (1, 1, 100, "transmission"),
            (1, 2, 800, "distribution"),
            (1, 1, None, "transmission"),
            (1, 0, 100, "other"),
            (1, 4, 800, "other"),
            (1, None, 800, "other"),
            (2, 1, 800, "other"),
            (None, 2, 100, "other"),
        ]:
            with self.subTest(group=group, role=role, size=size):
                data = self.water_data(group, role, size)
                a, b = mains(data, "water", 2026)
                self.assertEqual([a["waterClass"], b["waterClass"]], [expected] * 2)
                self.assertEqual([a["id"], b["id"]], [100, 101])
                self.assertFalse({"ASSETGROUP", "ASSETTYPE"} & a.keys())

    def test_water_requires_the_reviewed_subtype_domain(self):
        data = self.water_data(1, 1, 100)
        data["domains"]["waterMainTypes"]["1"] = "Distribution Main"
        with self.assertRaisesRegex(ValueError, "fresh cache"):
            list(mains(data, "water", 2026))
        del data["domains"]["waterMainTypes"]
        with self.assertRaisesRegex(ValueError, "fresh cache"):
            list(mains(data, "water", 2026))

    def test_clipped_polygons_keep_holes(self):
        border = geo.box(3900, 0, 4100, 120)
        island = geo.box(3920, 30, 3980, 90)
        [water] = clip(border.difference(island), "Polygon")
        self.assertEqual(len(water.interiors), 1)
        self.assertTrue(FRAME.covers(water))
        self.assertAlmostEqual(water.area, 8400)

    def test_zoning_polygons_share_edges_even_if_one_has_an_extra_vertex(self):
        west = geo.Polygon([(0, 0), (10.03, 0), (10.08, 50), (10.13, 100), (0, 100)])
        east = geo.Polygon([(10.03, 0), (20, 0), (20, 100), (10.13, 100)])
        records = list(zone_polygons([(west, "A"), (east, "B")]))
        self.assertEqual([r["code"] for r in records], ["A", "B"])
        bodies = [geo.Polygon(r["rings"][0], r["rings"][1:]) for r in records]
        self.assertTrue(geo.coverage_is_valid(bodies))
        self.assertAlmostEqual(sum(g.area for g in bodies), 2000)

    def test_only_a_reviewed_pair_of_zones_may_overlap_and_neither_is_drawn_there(self):
        west, east = geo.box(0, 0, 60, 100), geo.box(40, 0, 100, 100)
        with self.assertRaisesRegex(ValueError, "Overlapping zones"):
            list(zone_polygons([(west, "A"), (east, "B")]))
        records = list(zone_polygons([(west, "P1"), (east, "Z2")]))
        self.assertEqual([r["code"] for r in records], ["P1", "Z2"])
        self.assertEqual(
            [geo.Polygon(r["rings"][0]).area for r in records], [4000, 4000]
        )

    def test_a_hairline_overlap_joins_one_zone(self):
        west, east = geo.box(0, 0, 50.1, 100), geo.box(50, 0, 100, 100)
        records = list(zone_polygons([(west, "A"), (east, "B")]))
        self.assertAlmostEqual(
            sum(geo.Polygon(r["rings"][0]).area for r in records), 10000
        )

    def test_split_storm_line_keeps_gaps_and_unknown_fields(self):
        line = geo.LineString([(0, 0), (4100, 0), (4100, 100), (100, 100)])
        wgs84 = geo.transform(line, lambda xy: xy / SCALE + ORIGIN)
        row = {
            "OBJECTID": 1,
            "CrossSectionShape": "BOX",
            "NominalSize": 300,
            "InstallDate": None,
            "Material": "UNK",
        }
        domains = {"Material": {"UNK": "Unknown"}}
        data = {
            "domains": domains,
            "features": [{"geometry": geo.geometry.mapping(wgs84), "properties": row}],
        }
        a, b = mains(data, "storm", 2026)
        self.assertNotIn("waterClass", a)
        self.assertNotEqual(a["id"], b["id"])
        self.assertEqual(a["path"][-1], [4000, 0])
        self.assertEqual(b["path"][0], [4000, 100])
        self.assertIsNone(a["diameter"])
        self.assertIsNone(a["year"])
        self.assertEqual(a["material"], "")


if __name__ == "__main__":
    unittest.main()
