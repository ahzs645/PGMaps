"""Small synthetic ways exercise the same import as the regional PBF."""

import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from bc_trails_osm import edition, extract, layer_for, read_ways


class OpenStreetMapTest(unittest.TestCase):
    def test_filter(self):
        for tag in ["path", "bridleway", "cycleway", "track", "footway", "pedestrian", "steps"]:
            self.assertIsNotNone(layer_for({"highway": tag}))
            for key, value in [("area", "yes"), ("access", "private"), ("foot", "no")]:
                self.assertIsNone(layer_for({"highway": tag, key: value}))
        self.assertIsNone(layer_for({"highway": "primary"}))
        self.assertFalse(edition("trails").legend["cycling"][2])

    def test_ways_are_deduplicated_and_partitioned_by_first_node(self):
        data = """<osm version="0.6">
            <node id="1" lat="53.9" lon="-123.001"/>
            <node id="2" lat="53.9" lon="-123"/>
            <node id="3" lat="53.9" lon="-122.999"/>
            <node id="4" lat="53.901" lon="-123.001"/>
            <way id="10"><nd ref="1"/><nd ref="3"/><tag k="highway" v="footway"/></way>
            <way id="11"><nd ref="2"/><nd ref="1"/><tag k="highway" v="steps"/></way>
            <way id="12"><nd ref="1"/><nd ref="4"/><tag k="highway" v="path"/></way>
            <way id="13"><nd ref="4"/><nd ref="1"/><tag k="highway" v="path"/>
                <tag k="name" v="Hill"/><tag k="surface" v="fine_gravel"/></way>
            <way id="14"><nd ref="4"/><nd ref="2"/><tag k="highway" v="track"/></way>
        </osm>"""
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder) / "input.osm"
            db = Path(folder) / "ways.sqlite"
            src.write_text(data)
            extract(src, db)
            with self.assertRaises(FileExistsError):
                extract(src, db)
            with closing(sqlite3.connect(db)) as conn:
                groups = {
                    key: list(read_ways(conn, key, edition(key)))
                    for key in ("west", "east", "trails", "tracks")
                }
        self.assertEqual(
            {key: [r.fid for r in rows] for key, rows in groups.items()},
            {"west": [10], "east": [11], "trails": [13], "tracks": [14]},
        )
        trail = groups["trails"][0]
        self.assertEqual(trail.name, "Hill")
        self.assertEqual(trail.detail["surface"], "Fine gravel")
        self.assertEqual(trail.props["source_label"], "OpenStreetMap")
        self.assertGreater(trail.props["length_m"], 100)
