"""Regression tests for BC Offline Maps geometry, visibility and profile selection."""

import unittest

from shapely import LineString

from bc_trails_match import PathRecord, alternatives, deduplicate, name_key
from bc_trails_offline import (
    cached_terrain,
    match_routes,
    merge_names,
    osm_layer,
    provider_stats,
    valid_area,
)


def trail(fid, points, layer="municipal", name="Trout"):
    off = layer in ("restricted", "offline")
    src = "offline" if off else "bc_data"
    return PathRecord(
        fid,
        layer,
        src,
        str(fid),
        name,
        LineString(points),
        dict(source_label=src, activities=""),
        {},
        "",
        0 if off else 10,
    )


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        self.track = trail(1, [(0, 0), (100, 0)], "offline")
        self.visible = {"offline", "municipal"}

    def run_pair(self, other):
        merged, audit = deduplicate([other, self.track])
        return merged, alternatives(audit, merged, self.visible)

    def test_reversed_and_alias(self):
        alias = trail(2, [(100, 0), (55, 0), (0, 0)], name="Lakeside Loop")
        dup, _ = self.run_pair(alias)
        self.assertIs(dup[2], self.track)
        merge_names([alias, self.track], dup)
        self.assertIn("Lakeside Loop", self.track.detail["tags"])

    def test_shorter_contained(self):
        dup, _ = self.run_pair(trail(3, [(10, 0.1), (80, 0.2)]))
        self.assertIn(3, dup)

    def test_crossing_parallel_and_branches(self):
        for path in [
            [(50, -50), (50, 50)],
            [(0, 2), (100, 2)],
            [(0, 0), (77, 0), (115, 42)],
            [(0, 0), (135, 0)],
        ]:
            self.assertEqual(self.run_pair(trail(2, path)), ({}, {}))

    def test_near_match_kept_in_optional_layer(self):
        other = trail(2, [(0, 0), (30, 8), (70, 8), (100, 0)], name="Trout Trail")
        dup, optional = self.run_pair(other)
        self.assertFalse(dup)
        self.assertIs(optional[2], self.track)

    def test_near_offline_tracks_are_distinct(self):
        self.assertEqual(self.run_pair(trail(2, [(0, 0), (100, 0.5)], "offline")), ({}, {}))

    def test_different_survey_sections_stay_recoverable(self):
        self.track.line = LineString([(0, 0), (352, 0)])
        sections = [
            [(0, 1), (35, 2)],
            [(50, 0), (110, 8), (220, 8), (305, 2)],
        ]
        for path in sections:
            dup, optional = self.run_pair(trail(2, path, name="South Lookout"))
            self.assertFalse(dup)
            self.assertIs(optional[2], self.track)

    def test_closed_track_cannot_replace_public_line(self):
        self.track.layer = "restricted"
        self.assertEqual(self.run_pair(trail(2, [(0, 0), (100, 0)])), ({}, {}))

    def test_no_chained_matches(self):
        a = trail(2, [(0, 0), (100, 0)])
        b = trail(3, [(0, 0), (100, 0)])
        dup, _ = deduplicate([a, b, self.track])
        self.assertEqual([dup[2].fid, dup[3].fid], [1, 1])

    def test_route_integrity(self):
        reverse = trail(3, [(100, 0), (0, 0)])
        spur = trail(4, [(0, 0), (80, 0)])
        self.assertEqual(match_routes([self.track, reverse, spur]), {3: self.track})

    def test_generic_names(self):
        self.assertFalse(name_key("The unnamed trail"))
        self.assertNotEqual(name_key("Lower Bluff"), name_key("Upper Bluff"))
        self.assertEqual(name_key("Lake Trail"), name_key("lake"))

    def test_osm_paths_separate_from_links_and_roads(self):
        tags = dict(category="trail-like", highway="path")
        for kind in ("track", "path", "bridleway"):
            self.assertEqual(osm_layer(dict(tags, highway=kind)), "osm-paths")
        for kind in ("steps", "footway", "pedestrian", "cycleway"):
            self.assertEqual(osm_layer(dict(tags, highway=kind)), "osm-links")
        for changes in (
            dict(highway="service"),
            dict(category="other highway"),
            dict(access="private"),
            dict(foot="no"),
        ):
            self.assertIsNone(osm_layer(dict(tags, **changes)))

    def test_shared_geometry_does_not_copy_another_providers_chart(self):
        cache = {1: [None] * 13 + [dict(climb=35, profile=[400, 435])]}
        self.assertEqual(cached_terrain(cache, 1, self.track.line, 100), {})

    def test_profile_deltas_and_rejection(self):
        p = dict(
            stat_distance=110,
            stat_alt_climb=10,
            stat_alt_descent=-5,
            elevation_chart="[580,10,-5]",
            stat_alt_max=590,
        )
        detail = provider_stats(p, 110)
        self.assertEqual(detail["profile"], [580, 590, 585])
        self.assertEqual(detail["descent"], 5)
        self.assertEqual(provider_stats(p, 230), {})
        self.assertEqual(provider_stats(dict(p, elevation_chart=None), 110), {})
        self.assertFalse(valid_area(LineString([(0, 0), (0, 1)])))


if __name__ == "__main__":
    unittest.main()
