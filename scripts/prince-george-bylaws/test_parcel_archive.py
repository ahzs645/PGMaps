import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from parcel_archive import append_observation


def feature(pid, fields=None):
    return {
        "type": "Feature",
        "properties": {"ParcelID": pid, "LegalPlanID": "765", "ZONECODE": "RT2",
                       "OBJECTID": 99, "Owner": "private attribute", **(fields or {})},
        "geometry": {"type": "Polygon", "coordinates": [[[-122.75, 53.9], [-122.74, 53.9],
                     [-122.74, 53.91], [-122.75, 53.9]]]},
    }


class ParcelArchiveTest(unittest.TestCase):
    def test_backfill_inserts_the_city_historic_moment_without_replacing_the_live_capture(self):
        with TemporaryDirectory() as location:
            directory = Path(location)
            recent = "2026-12-09T08:05:24Z"
            older = "2025-07-28T19:00:00Z"
            append_observation(directory, [feature("032592493")], [feature("0")], {}, {}, recent)
            fields = {"historicMoment": 1753729200000, "retrievedAt": recent}
            append_observation(directory, [feature("001234567")], [feature("0")], fields, fields, older, backfill=True)
            observations = json.loads((directory / "index.json").read_text())["snapshots"]
            self.assertEqual([older, recent], [row["observedAt"] for row in observations])
            self.assertEqual(fields, observations[0]["parcels"]["source"])
            self.assertEqual(observations[0]["zoning"]["hash"], observations[1]["zoning"]["hash"])

    def test_deduplicates_asset_versions_and_preserves_prior_observations(self):
        with TemporaryDirectory() as location:
            directory = Path(location)
            parcels = [feature("001234567"), feature("001234568")]
            zone = feature("0")
            one = append_observation(directory, parcels, [zone], {}, {}, "2026-12-09T09:00:00Z")
            self.assertIsNone(append_observation(
                directory, list(reversed(parcels)), [feature("0", {"OBJECTID": 1234})], {}, {}, "2026-12-10T09:00:00Z",
            ))
            two = append_observation(directory, parcels, [feature("0", {"ZONECODE": "RT1"})], {}, {}, "2026-12-11T09:00:00Z")
            self.assertEqual(one["parcels"]["hash"], two["parcels"]["hash"])
            self.assertNotEqual(one["zoning"]["hash"], two["zoning"]["hash"])
            self.assertEqual(2, len(json.loads((directory / "index.json").read_text())["snapshots"]))
            filename = directory / "layers" / (one["parcels"]["hash"] + ".geojson.gz")
            with gzip.open(filename, "rt") as fp:
                self.assertEqual({"ParcelID", "LegalPlanID"}, set(json.load(fp)["features"][0]["properties"]))


if __name__ == "__main__":
    unittest.main()
