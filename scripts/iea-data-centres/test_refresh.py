import gzip
import io
import json
import tempfile
import unittest
from contextlib import ExitStack, redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch
from urllib.error import URLError

import refresh


HUB = {
    "hub_name": 'Test "City" ñ', "market": "Example", "type": "less",
    "value": None, "longitude": -45.7, "latitude": 17.7,
}
PLANNED = dict(HUB, type="greater2026", value=800.75)
RAW = refresh.compact([HUB, PLANNED]).decode()
MODULE = 'const x = JSON.parse(`' + RAW + '`);'
HEADERS = {'ETag': '"test"', 'Last-Modified': 'Sun, 15 Feb 2026 12:00:00 GMT'}


class ParsingTests(unittest.TestCase):
    def test_supported_json_forms(self):
        for form in (MODULE, 'const a=' + RAW, 'JSON.parse(' + json.dumps(RAW) + ')'):
            with self.subTest(form=form):
                rows, size = refresh.extract('const other=[{"id":"x"}];' + form)
                self.assertEqual(size, len(RAW.encode()))
                self.assertEqual(rows, [HUB, PLANNED])
                self.assertIsNone(rows[0]['value'])

    def test_ambiguous_or_missing(self):
        for script in ('[]', 'not JSON', MODULE + MODULE, MODULE[:50]):
            with self.assertRaises(ValueError):
                refresh.extract(script)

    def test_invalid_rows(self):
        for row in ({}, dict(HUB, latitude=91), dict(HUB, longitude=-181),
                    dict(HUB, value=-1), dict(HUB, value=True), dict(HUB, value=float("nan")),
                    dict(HUB, market=" "), dict(HUB, type="new"), dict(HUB, hub_name=9)):
            with self.subTest(row=row), self.assertRaises(ValueError):
                refresh.validate([row])


class RefreshTests(unittest.TestCase):
    def setUp(self):
        contexts = ExitStack()
        self.addCleanup(contexts.close)
        self.folder = Path(contexts.enter_context(tempfile.TemporaryDirectory()))
        self.out = self.folder / "hubs.json.gz"
        contexts.enter_context(redirect_stderr(io.StringIO()))
        self.stdout = contexts.enter_context(redirect_stdout(io.StringIO()))

    def test_input_import(self):
        path = self.folder / 'local.js'
        path.write_text(MODULE, encoding='utf-8')
        refresh.update_project(self.folder, hubs_only=True, source_file=path)
        obj = json.loads(gzip.decompress(self.out.read_bytes()))
        self.assertEqual(obj["hubs"], [HUB, PLANNED])
        self.assertIsNone(obj["meta"]["url"])

    @patch("refresh.request")
    def test_etag_and_fallback(self, request):
        request.side_effect = [URLError('no connection'), (200, HEADERS, MODULE.encode()), None]
        refresh.update_project(self.folder, hubs_only=True)
        self.assertEqual(json.loads(gzip.decompress(self.out.read_bytes()))['meta']['url'], refresh.DFS)
        with patch('refresh.publish') as publish:
            refresh.update_project(self.folder, hubs_only=True)
            publish.assert_not_called()
        request.assert_called_with(refresh.DFS, refresh.ORIGIN, HEADERS['ETag'])
        self.assertIn('304', self.stdout.getvalue())

    @patch("refresh.request")
    def test_catalog_tracks_source_counts_and_date_without_rewriting_on_304(self, request):
        self.folder = self.folder / "project"
        package = self.folder.with_suffix(".json")
        package.write_text(json.dumps({"catalogMetrics": [
            {"label": "Hub records", "value": "4"}, {"label": "Markets", "value": "5"},
        ]}))
        request.side_effect = [(200, HEADERS, MODULE.encode()), None]
        with patch("refresh.subprocess.run") as indexer:
            for _ in range(2):
                refresh.update_project(self.folder, hubs_only=True)
                refresh.update_catalog(self.folder)
            indexer.assert_called_once()
        project = json.loads(package.read_text())
        self.assertEqual(project["updated"], "15 Feb 2026")
        self.assertEqual([m["value"] for m in project["catalogMetrics"]], ["2", "1"])

    @patch("refresh.request")
    def test_corrupt_local_gzip_triggers_full_refresh(self, request):
        self.out.write_bytes(b"corrupt")
        request.return_value = 200, HEADERS, MODULE.encode()
        refresh.update_project(self.folder, hubs_only=True)
        request.assert_called_once_with(refresh.BLOB, refresh.ORIGIN, None)
        self.assertEqual(json.loads(gzip.decompress(self.out.read_bytes()))["hubs"], [HUB, PLANNED])

    @patch("refresh.request")
    def test_force_ignores_cached_etag(self, request):
        request.return_value = 200, HEADERS, MODULE.encode()
        refresh.update_project(self.folder, hubs_only=True)
        refresh.update_project(self.folder, hubs_only=True, force=True)
        request.assert_called_with(refresh.BLOB, refresh.ORIGIN, None)

    @patch("refresh.request")
    def test_no_data_loss(self, request):
        request.return_value = 200, HEADERS, MODULE.encode()
        refresh.update_project(self.folder, hubs_only=True)
        original = self.out.read_bytes()
        for failure in [URLError("timeout"), (200, {}, b'<html>error</html>'),
                        (200, {}, MODULE.replace('less', 'future').encode())]:
            with self.subTest(failure=failure):
                request.side_effect = [failure, failure]
                with self.assertRaises(ValueError):
                    refresh.update_project(self.folder, hubs_only=True)
                self.assertEqual(original, self.out.read_bytes())

    def test_cable_filter_geometry_and_incomplete_response(self):
        route = {"properties": {"id": "online"}, "geometry": {
            "type": "MultiLineString", "coordinates": [[[1, 2], [3, 4]], [[3, 4], [5, 6]]]}}
        inactive = dict(route, properties={"id": "planned"})
        source = {"features": [route, inactive, dict(route, geometry=None)]}
        data = refresh.network_lines(source, {"online"})
        self.assertEqual(data["features"][0]["geometry"], route["geometry"])
        with self.assertRaises(ValueError):
            refresh.network_lines(dict(source, numberMatched=4))
        with self.assertRaises(ValueError):
            refresh.network_lines(source, {"missing"})

    @patch("refresh.request")
    def test_bad_line_source_keeps_existing_hubs(self, request):
        request.return_value = 200, HEADERS, MODULE.encode()
        refresh.update_project(self.folder, hubs_only=True)
        original = self.out.read_bytes()
        request.side_effect = [
            (200, HEADERS, MODULE.replace("Test", "Changed").encode()),
            (200, {}, b'{"features":[]}'),
        ]
        with self.assertRaises(ValueError):
            refresh.update_project(self.folder)
        self.assertEqual(original, self.out.read_bytes())

    @patch("refresh.request")
    def test_cors_probe_distinguishes_connection_failure(self, request):
        request.side_effect = [(200, {'Access-Control-Allow-Origin': '*'}, b'')] * 2 + [
            URLError('proxy'), (206, {}, b''),
            (206, {'Access-Control-Allow-Origin': 'https://www.iea.org'}, b'')] + [(200, {}, b'')] * 3
        self.assertEqual(refresh.probe(refresh.ORIGIN), 0)
        self.assertIn('CORS unknown', self.stdout.getvalue())
        self.assertIn('blocked by CORS', self.stdout.getvalue())
        self.assertIn('allowed', self.stdout.getvalue())
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main()
