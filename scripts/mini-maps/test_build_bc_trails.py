"""End-to-end CLI tests with tiny synthetic geometries and a synthetic source register."""

import csv
import gzip
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import closing
from pathlib import Path
from xml.etree import ElementTree as ET

import build_bc_trails as builder
import shapely
from mapbox_vector_tile.Mapbox.vector_tile_pb2 import tile
from pmtiles.reader import MemorySource, Reader, all_tiles


class PackageTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        (self.root / "data").mkdir()
        (self.root / "source").mkdir()
        with (self.root / "source/Sources.csv").open(
            "w", encoding="utf-8-sig", newline=""
        ) as csvfile:
            writer = csv.writer(csvfile)
            writer.writerow(["layer", "terms", "licence", "credit", "provider"])
            for key, (provider, _) in builder.GOVERNMENT.items():
                writer.writerow(
                    [
                        key,
                        "https://example.org",
                        "OGL – " + provider,
                        "Credit " + provider + ".",
                        provider,
                    ]
                )
        self.styles()
        with closing(sqlite3.connect(self.root / "data/trails_deduped.gpkg")) as db:
            db.executescript("""
                CREATE TABLE trail_geometries(fid,geometry_id,primary_source,primary_source_id,geom,length_m);
                CREATE TABLE trail_identities(geometry_id,source,source_id,source_layer,name,quality,difficulty,activities,region);
                CREATE TABLE trail_heads(fid,provider,listing,area,coverage_result,geom);
            """)
            sources = [
                ("bc_data", "prince_george/1"),
                ("bc_data", "heritage/2"),
                ("bc_data", "bc_rec_review/3"),
                ("trailforks_api", "4"),
                ("trailforks_mvt", "5"),
                ("osm", "way/6"),
            ]
            for fid, (source, sid) in enumerate(sources, start=1):
                x = 1_000_000 + 1000 * fid
                line = shapely.LineString([(x, 900_000), (x + 900, 905_000)])
                geom = b"GP\x00\x01" + (3005).to_bytes(4, "little") + line.wkb
                db.execute(
                    "INSERT INTO trail_geometries VALUES(?,?,?,?,?,?)",
                    (fid, str(fid), source, sid, geom, line.length),
                )
                quality = {"bc_data": "source", "trailforks_api": "exact"}.get(source, "overview")
                db.execute(
                    "INSERT INTO trail_identities VALUES(?,?,?,?,?,?,?,?,?)",
                    (
                        str(fid),
                        source,
                        sid,
                        sid.partition("/")[0],
                        "Example" if fid != 1 else "",
                        quality,
                        "4" if fid == 4 else "",
                        {
                            1: "Walking",
                            4: "hike,trailrun",
                            5: "act_ebike;act_mtb",
                            6: "living_street",
                        }.get(fid, ""),
                        "Prince George" if fid == 4 else "",
                    ),
                )
            db.execute("""INSERT INTO trail_identities VALUES
                       ('2','bc_data','bc_rec_review/7','bc_rec_review','Pending','source','','','')""")
            db.commit()

    def styles(self):
        docs = self.root / "docs"
        docs.mkdir()
        (docs / "Trailforks-map-symbols.csv").write_text(
            "group,swatch_type,color\ntrails,line,#46b414\nroad,line,#ffffff\n"
        )
        with (docs / "Trailforks-trail-difficulty-style.csv").open("w") as f:
            writer = csv.writer(f)
            writer.writerow(["difficulty", "label", "color"])
            for code in range(1, 14):
                writer.writerow([code, "Intermediate" if code == 4 else f"Grade {code}", "#148CF0"])
            writer.writerow(["", "Unknown", " #FF0000"])
        (self.root / "styles").mkdir()
        qml = ET.Element("qgis")
        for i, (provider, color, style) in enumerate(
            [
                ("bc_data", "#8A8679", "solid"),
                ("osm", "#6D8EA3", "dash"),
                ("trailforks_api", "#FF0000", "solid"),
                ("trailforks_mvt", "#FF0000", "dash"),
            ]
        ):
            ET.SubElement(qml, "rule", filter=f"\"primary_source\" = '{provider}'", symbol=str(i))
            symbol = ET.SubElement(qml, "symbol", name=str(i))
            ET.SubElement(symbol, "Option", name="line_color", value=color)
            ET.SubElement(symbol, "Option", name="line_style", value=style)
        ET.ElementTree(qml).write(self.root / "styles/trailforks-approx.qml")
        (self.root / "styles/fsr-approx.qml").write_text(
            '<qgis><Option name="line_color" value="#7C88FF"/>'
            '<Option name="line_style" value="dash"/></qgis>'
        )

    def package(self, *args):
        subprocess.run([sys.executable, builder.__file__, self.root, self.root, *args], check=True)
        edition = args[1] if args else "open"
        path = self.root / f"BC-Trails-{edition}.pgmaps.zip"
        with zipfile.ZipFile(path) as z:
            self.assertEqual(z.namelist(), ["manifest.json", "map.pmtiles", "index.ndjson"])
            self.assertFalse(z.comment)
            for item in z.infolist():
                self.assertEqual(item.compress_type, zipfile.ZIP_STORED)
                self.assertFalse(item.flag_bits or item.extra or item.comment)
            manifest = json.loads(z.read("manifest.json"))
            lines = z.read("index.ndjson").splitlines()
            self.assertTrue(all(len(line) < 4096 for line in lines))
            self.index = {row[0]: row for row in map(json.loads, lines)}
            self.assertEqual(len(lines), len(self.index))
            self.assertEqual(len(lines), sum(layer["count"] for layer in manifest["layers"]))
            self.tiles = MemorySource(z.read("map.pmtiles"))
            reader = Reader(self.tiles)
            self.assertEqual(reader.metadata()["attribution"], manifest["attribution"])
            self.assertNotIn(str(self.root), json.dumps(reader.metadata()))
            self.assertEqual(manifest["format"], "pgmaps-minimap-v2")
            return manifest

    def test_default_excludes_private_and_secondary_review_records(self):
        manifest = self.package()
        self.assertEqual(manifest["id"], "bc-trails-open")
        self.assertEqual(
            [(layer["id"], layer["count"]) for layer in manifest["layers"]], [("municipal", 1)]
        )
        self.assertNotIn("Trailforks", manifest["attribution"])
        self.assertNotIn("palette", manifest["layers"][0])
        self.assertEqual(list(self.index), [1])
        self.assertEqual(self.index[1][2], "")
        self.assertEqual(manifest["attribution"].count("Credit Canada."), 1)

    def test_private_keeps_every_geometry_once(self):
        manifest = self.package("--edition", "local")
        self.assertEqual(sum(layer["count"] for layer in manifest["layers"]), 6)
        review = next(layer for layer in manifest["layers"] if layer["id"] == "review")
        self.assertEqual(review["count"], 2)
        self.assertFalse(review["visible"])
        self.assertIn("Do not redistribute", manifest["description"])
        self.assertIn("Trailforks", manifest["attribution"])
        self.assertIn("ODbL", manifest["attribution"])

    def test_encoded_labels_match_provider_quality_and_legend(self):
        manifest = self.package("--edition", "local")
        labels = {layer["id"]: layer["label"] for layer in manifest["layers"]}
        features = {}
        for (z, _, _), data in all_tiles(self.tiles):
            if z != builder.MAX_ZOOM:
                continue
            for layer in tile.FromString(gzip.decompress(data)).layers:
                for feature in layer.features:
                    props = {
                        layer.keys[key]: layer.values[val].ListFields()[0][1]
                        for key, val in zip(feature.tags[::2], feature.tags[1::2])
                    }
                    self.assertEqual(props["layer_label"], labels[layer.name])
                    record = self.index[feature.id]
                    self.assertEqual(record[1], layer.name)
                    self.assertEqual(record[2], props["name"])
                    self.assertEqual(record[9], props["difficulty"])
                    self.assertEqual(record[10], props["activities"])
                    self.assertEqual(record[13], json.loads(props["trail"]))
                    self.assertEqual(layer.name, props["layer_id"])
                    self.assertAlmostEqual(record[11], props["length_m"], delta=0.01)
                    features[feature.id] = props
        self.assertEqual(features.keys(), self.index.keys())
        self.assertEqual(features[1]["source_label"], "City of Prince George")
        self.assertEqual(features[1]["quality_label"], "Source geometry")
        self.assertEqual(features[1]["layer_label"], "Municipal trails")
        self.assertEqual(features[4]["source_label"], "Trailforks")
        self.assertEqual(features[4]["quality_label"], "Recorded track")
        self.assertEqual(features[5]["quality_label"], "Generalized overview")
        self.assertEqual(features[6]["source_label"], "OpenStreetMap")
        self.assertEqual(features[6]["source_id"], "way/6")

    def test_solid_and_dashed_styles_and_search_index(self):
        manifest = self.package("--edition", "local")
        layers = {row["id"]: row for row in manifest["layers"]}
        self.assertEqual(layers["municipal"]["color"], "#8A8679")
        self.assertTrue(layers["osm"]["dashed"])
        self.assertEqual(layers["osm"]["color"], "#6D8EA3")
        self.assertFalse(layers["trailforks-exact"]["dashed"])
        self.assertTrue(layers["trailforks-overview"]["dashed"])
        self.assertNotIn("palette", layers["osm"])
        palette = layers["trailforks-exact"]["palette"]
        self.assertEqual(len(palette), 14)
        self.assertEqual(palette[-1], {"label": "Unknown", "color": "#FF0000"})
        self.assertEqual(self.index[4][9:11], ["Intermediate", "Hiking, Trail running"])
        self.assertEqual(self.index[4][12], "Prince George")
        self.assertEqual(self.index[5][9:11], ["Unknown", "E-bike, Mountain biking"])
        self.assertEqual(self.index[6][10], "Living street")
        for row in self.index.values():
            self.assertEqual(len(row), 14)
            self.assertEqual(len(row[13]["at"]), 2)
            self.assertGreater(row[11], 0)
            self.assertLess(row[3], row[5])
            self.assertLess(row[4], row[6])

    def test_uneven_elevation_samples_and_invalid_tracks(self):
        sample = builder.profile_samples
        heights = sample(dict(distance="0,10,100", altitude="50,100,10"))
        self.assertEqual(len(heights), 101)
        self.assertEqual([heights[i] for i in (0, 10, 50, 100)], [50, 100, 60, 10])
        for bad in ("0,100", "0,20,1", "0,0,0", "1,10,100", "0,nan,100"):
            self.assertIsNone(sample(dict(distance=bad, altitude="50,100,10")))

    def test_private_stats_and_supplement_do_not_enter_open_package(self):
        row = dict(
            trailid=4,
            stats=dict(distance="100", alt_climb=4, alt_descent=-2, grade=2, time=65),
            track=dict(distance="0,100", altitude="10,12"),
            description="<p>Forest walk</p>",
        )
        with gzip.open(self.root / "source/Trailforks-BC-trails.jsonl.gz", "wt") as out:
            out.write(json.dumps(row))
        details = self.root / "extra.json"
        details.write_text(json.dumps({"5": dict(name="Example", relative=True, profile=[1,3,0])}))
        self.package("--edition", "local", "--trail-details", str(details))
        track = self.index[4][13]
        self.assertEqual(track["description"], "Forest walk")
        self.assertEqual(track["descent"], 2)
        self.assertEqual(track["profile"][50], 11)
        self.assertTrue(self.index[5][13]["relative"])
        self.package()
        self.assertEqual(list(self.index[1][13]), ["at"])

    def test_private_access_roads_and_start_checks(self):
        with closing(sqlite3.connect(self.root / "data/trails_deduped.gpkg")) as db:
            db.execute("UPDATE trail_identities SET name='Upper FSR' WHERE source_id='5'")
            db.execute(
                "UPDATE trail_identities SET name='North Road access' WHERE source_id='heritage/2'"
            )
            geom = b"GP\x00\x01" + (3005).to_bytes(4, "little") + shapely.Point(1000000, 900000).wkb
            db.execute(
                "INSERT INTO trail_heads VALUES(1,'Sample','Start','Prince George','Within 25 m',?)",
                (geom,),
            )
            db.commit()
        layers = {row["id"]: row for row in self.package("--edition", "local")["layers"]}
        self.assertEqual(len(self.index), 7)
        self.assertEqual(self.index[5][1:3], ["fsr", "Upper FSR"])
        self.assertEqual(self.index[5][7], "Trailforks")
        self.assertEqual(self.index[2][1], "fsr-review")
        self.assertTrue(layers["fsr"]["visible"])
        self.assertFalse(layers["fsr-review"]["visible"])
        for layer in ("fsr", "fsr-review"):
            self.assertEqual(layers[layer]["color"], "#7C88FF")
            self.assertTrue(layers[layer]["dashed"])
            self.assertNotIn("palette", layers[layer])
        self.assertEqual(layers["starts"]["geometry"], "point")
        self.assertEqual(self.index[7][1:3], ["starts", "Start"])
        self.assertEqual(self.index[7][3:5], self.index[7][5:7])
        self.assertEqual(self.index[7][7:], ["Sample", "Within 25 m", "", "", 0, "Prince George"])
        self.assertEqual(self.package()["layers"][0]["count"], 1)
        self.assertEqual(list(self.index), [1])

    def test_access_road_matching_is_approximate_and_private_only(self):
        for name in [
            "Fsr 20",
            "Forest Service Road",
            "UPPER RESOURCE ROAD",
            "Rd access",
            "ROAD ACCESS",
        ]:
            self.assertEqual(builder.category("osm", "1", False, True, name), "fsr")
            self.assertIsNone(builder.category("osm", "1", False, False, name))
        self.assertEqual(builder.category("osm", "1", False, True, "Forest Trail"), "osm")
        self.assertEqual(builder.category("bc_data", "heritage/1", True, True, "FSR"), "fsr-review")
        self.assertIsNone(builder.category("bc_data", "heritage/1", True, False, "FSR"))

    def test_mismatched_style_stops_private_build(self):
        path = self.root / "styles/trailforks-approx.qml"
        path.write_text(path.read_text().replace("#FF0000", "#123456"))
        with self.assertRaisesRegex(ValueError, "Difficulty colour"):
            builder.local_styles(self.root)

    def test_unrecognized_licence_stops_export(self):
        path = self.root / "source/Sources.csv"
        path.write_text(path.read_text().replace("OGL – Canada", "Access only"))
        with self.assertRaisesRegex(ValueError, "licence register"):
            builder.read_register(path, False)

    def test_unknown_government_layer_stops_export(self):
        with self.assertRaisesRegex(ValueError, "source ID"):
            builder.category("bc_data", "unknown/1", False, False)


if __name__ == "__main__":
    unittest.main()
