import importlib.util
import unittest
from pathlib import Path

modpath = Path(__file__).with_name("import_bclaws_versions.py")
spec = importlib.util.spec_from_file_location("import_bclaws_versions", modpath)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def history(rows, changes):
    return {"pointInTime": {"changes": changes},
            "consolidations": [{"collection": c, "date": d, "sections": s} for c, d, s in rows]}


class VersionsTest(unittest.TestCase):
    def test_tidy_drops_the_space_older_xml_leaves_before_punctuation(self):
        self.assertEqual(mod.tidy("the Forest Act ; and ( a) the Water Act ,"), "the Forest Act; and (a) the Water Act,")

    def test_section_numbers_a_change_note_names(self):
        self.assertEqual(mod.changed_sections("Section 64 (1) (b) BEFORE amended by BC Reg 1/2014"), ["64"])
        self.assertEqual(mod.changed_sections("Sections 2 and 3 were repealed"), ["2", "3"])
        self.assertEqual(mod.changed_sections("Part 2.1 was added"), ["*"])

    def test_a_recorded_change_bounds_the_window_where_consolidations_confirm_it(self):
        h = history([("a", "2015-01-01", {"64": "x"}), ("b", "2016-01-01", {"64": "y"}),
                     ("c", "2017-01-01", {"64": "y"}), ("d", "2018-01-01", {"64": "z"})],
                    {"2015-06-30": ["64"], "2017-06-30": ["64"]})
        w = mod.window(h, "2016-01-01", ["64"])
        self.assertEqual((w["from"], w["through"]), ("2015-06-30", "2017-06-29"))

    def test_a_change_the_record_does_not_list_leaves_the_gap_uncovered(self):
        h = history([("a", "2015-01-01", {"52": "x"}), ("b", "2016-01-01", {"52": "y"}),
                     ("c", "2017-01-01", {"52": "y"})], {})
        w = mod.window(h, "2017-01-01", ["52"])
        self.assertEqual((w["from"], w["through"]), ("2016-01-01", "2017-01-01"))

    def test_a_change_to_another_section_does_not_split_the_window(self):
        h = history([("a", "2015-01-01", {"64": "x", "1": "p"}), ("b", "2016-01-01", {"64": "x", "1": "q"})],
                    {"2015-06-30": ["1"]})
        w = mod.window(h, "2015-01-01", ["64"])
        self.assertEqual((w["from"], w["through"]), ("2015-01-01", "2016-01-01"))

    def test_pdf_layout_never_becomes_an_xml_amendment_date(self):
        h = history([("a", "2023-12-31", {"14": "xml"}), ("b", "2024-12-31", {"14": "xml"})], {})
        h["sourceId"] = "bc.fppr"
        h["consolidations"].insert(1, {
            "collection": "pit-2024-04-01", "date": "2024-04-01", "method": "point-in-time-pdf",
            "inForce": {"from": "2024-04-01", "through": "2024-07-14"}, "sections": {"14": "pdf-layout"},
        })
        xml = mod.window(h, "2023-12-31", ["14"])
        self.assertEqual((xml["from"], xml["through"]), ("2023-12-31", "2024-12-31"))
        pdf = mod.window(h, "2024-04-01", ["14"])
        self.assertEqual((pdf["from"], pdf["through"]), ("2024-04-01", "2024-07-14"))
        del h["consolidations"][1]["inForce"]
        with self.assertRaisesRegex(ValueError, "printed PDF window"):
            mod.window(h, "2024-04-01")


if __name__ == "__main__":
    unittest.main()
