import json
import unittest

from build_municipal import numeric
from cadastre import cadastral_pid
from monitor import OUT, TRACKED, compare, inventory, preserve_dates, source_id


class MunicipalTests(unittest.TestCase):
    def test_cadastral_pid(self):
        self.assertEqual(cadastral_pid(" 001234567 "), "001234567")
        for token in (None, 123456789, "12345678", "1234567890", "EPS3221", "123 45678", "１２３４５６７８９"):
            self.assertIsNone(cadastral_pid(token))

    def test_only_identical_observations_retain_previous_dates(self):
        old = dict(observed="2026-12-10", inventory="a", records=1, documents={"1": "b"}, catalogue="c")
        step = dict(old, observed="2026-12-12")
        saved = preserve_dates(step.copy(), old)
        self.assertEqual(saved["previous"], ["2026-12-10"])
        self.assertEqual(preserve_dates(step.copy(), saved), saved)
        self.assertEqual(preserve_dates(dict(step, inventory="new"), old)["previous"], [])
        with self.assertRaises(ValueError):
            preserve_dates(old.copy(), saved)

    def test_inventory_and_sources(self):
        catalogue = json.loads((OUT / "catalogue.json").read_text())
        rows = inventory()
        self.assertEqual(
            [row["record_id"] for row in rows],
            [item["id"] for item in catalogue["register"]],
        )
        for row, item in zip(rows, catalogue["register"], strict=True):
            for key in ("number", "title", "adopted"):
                self.assertEqual(row[key], item[key])
            self.assertEqual(row["status"] != "indexed", item["missing"])
            number = source_id(row)
            if number in TRACKED:
                source = catalogue["sources"][number]
                self.assertEqual(source["url"], row["document_urls"])
                self.assertEqual(source["sha256"], row["document_sha256"])
        self.assertEqual(sorted(TRACKED), sorted(catalogue["sources"]))

    def test_register_drift_and_ambiguous_data(self):
        a, b = inventory()[:2]
        c = dict(b, record_id="new", title="Repeal Bylaw")
        changes = compare([a, b], [dict(a, title="Amendment Bylaw"), c])
        self.assertEqual({v["kind"] for v in changes}, {"missing", "added", "modified"})
        self.assertTrue(
            next(v for v in changes if v["kind"] == "added")["possible_repeal"]
        )
        self.assertTrue(
            next(v for v in changes if v["kind"] == "modified")["possible_amendment"]
        )
        self.assertEqual(compare([a, b], [b, a]), [])
        for after in ([], [a, a]):
            with self.assertRaises(ValueError):
                compare([a, b], after)

    def test_extractor_respects_units_and_conditions(self):
        def limits(text):
            return numeric(
                {"text": text, "page": 1, "clause": "1.1", "scope": "subdivision"}
            )

        self.assertEqual(limits("The minimum site area is 0.4 ha.")[0]["value"], 4000)
        self.assertTrue(
            limits("Maximum height is 12 m, except for dwellings.")[0]["conditional"]
        )
        self.assertFalse(limits("Minimum site area is 15 m."))
        self.assertFalse(limits("Maximum height is 25 m for residential buildings."))
        self.assertFalse(limits("Maximum height is 25 feet."))
        self.assertEqual(
            len(limits("The minimum front, side, and rear yards are 6.0 m.")), 4
        )
