"""Offline source-reader checks: scope, printed dates and paragraph references."""
import json
import tempfile
import unittest
from pathlib import Path

import import_bclaws_pdf_versions as reader


TEXT = """Point in time from June 26 to July 14, 2023
Contents
     1  Definitions                                           1
    14  Identifying forest development units                  2
    33  When site plans not required                         3
     SCHEDULE 1 – FACTORS                                    4
\fB.C. Reg. 14/2004           FOREST AND RANGE PRACTICES ACT
FOREST PLANNING AND PRACTICES REGULATION
Definitions
    1      (1) In this regulation:
              “Act” means the Forest and Range Practices Act.
Last amended June 26, 2023                                    1
Point in time from June 26 to July 14, 2023
\fFOREST AND RANGE PRACTICES ACT            B.C. Reg. 14/2004
Identifying forest development units
    14     (1) A plan identifies the unit.
           (2) A person must identify the things that
                 (a) are in the unit, and
                 (b) are in effect
                         (i) on the submission date, or
                        (ii) four months before submission.
                   [am. B.C. Reg. 1/2020.]

When site plans not required

    33     (1) A site plan is not required if
                 (a) harvesting
                         (i) removes a safety hazard, or
                        (ii) is limited to the specified volume;
                 (b) the holder has the exemption.
           (2) The road work is limited to improving safety.

                            SCHEDULE 1
    1      Schedule-only section.
                        AMENDMENTS NOT IN FORCE
    34.1   A future forest operations map requirement.
"""


class PrintedDates(unittest.TestCase):
    def test_requires_the_same_bounded_window_everywhere(self):
        self.assertEqual(reader.printed_window(TEXT), {"from": "2023-06-26", "through": "2023-07-14"})
        with self.assertRaisesRegex(ValueError, "conflicting"):
            reader.printed_window(TEXT + "\nPoint in time from June 26 to July 15, 2023")
        with self.assertRaisesRegex(ValueError, "no bounded"):
            reader.printed_window("Last amended June 26, 2023")

    def test_rejects_date_url_mismatch(self):
        with self.assertRaisesRegex(ValueError, "does not match"):
            reader.capture({"id": "bc.fppr"}, reader.versions.BASE + "document/id/crbc/crbc/14_2004_pit_2023_07_15", b"%PDF-fixture", TEXT)

    def test_refuses_an_unimplemented_or_misidentified_source(self):
        url = reader.versions.BASE + "document/id/crbc/crbc/14_2004_pit_2023_06_26"
        with self.assertRaisesRegex(ValueError, "supports only bc.fppr"):
            reader.capture({"id": "bc.frpa"}, url, b"%PDF-fixture", TEXT)
        with self.assertRaisesRegex(ValueError, "identity or date"):
            reader.capture({"id": "bc.fppr"}, url.replace("14_2004", "200_2003"), b"%PDF-fixture", TEXT)
        with self.assertRaisesRegex(ValueError, "does not identify"):
            reader.capture({"id": "bc.fppr"}, url, b"%PDF-fixture", TEXT.replace("FOREST PLANNING AND PRACTICES REGULATION", "UNRELATED REGULATION"))


class SectionIndex(unittest.TestCase):
    def test_keeps_only_main_sections_with_paragraph_references(self):
        sections = reader.index_text(TEXT, "bc.fppr")
        self.assertEqual([s["number"] for s in sections], ["1", "14", "33"])
        s = sections[1]
        self.assertIn("(2)(b)(ii)", [b["ref"] for b in s["blocks"]])
        self.assertEqual(s["blocks"][-1]["text"], "four months before submission.")
        self.assertNotIn("When site plans", " ".join(b["text"] for b in s["blocks"]))
        self.assertNotIn("B.C. Reg.", " ".join(b["text"] for b in s["blocks"]))

    def test_fails_if_a_contents_section_is_missing(self):
        with self.assertRaisesRegex(ValueError, "missing from the body"):
            reader.index_text(TEXT.replace("    33     (1)", "    XX     (1)"), "bc.fppr")

    def test_never_overwrites_a_different_source_sharing_the_window(self):
        url = reader.versions.BASE + "document/id/crbc/crbc/14_2004_pit_2023_06_26"
        report, _ = reader.capture({"id": "bc.fppr"}, url, b"%PDF-fixture", TEXT)
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / "stored.json"
            reader.refuse_replacement(out, report)
            out.write_text(json.dumps(report))
            reader.refuse_replacement(out, report)
            for changed in ({"method": "archived-consolidation-xml"}, {"version": {"pdfSha256": "another hash"}}):
                out.write_text(json.dumps({**report, **changed}))
                with self.assertRaisesRegex(ValueError, "different edition or format"):
                    reader.refuse_replacement(out, report)

    def test_retains_the_whole_source_separately_from_its_operative_index(self):
        url = reader.versions.BASE + "document/id/crbc/crbc/14_2004_pit_2023_06_26"
        report, row = reader.capture({"id": "bc.fppr"}, url, b"%PDF-fixture", TEXT)
        self.assertEqual(report["wholeText"], TEXT)
        self.assertNotIn("34.1", row["sections"])
        self.assertEqual(row["pdfSha256"], report["version"]["pdfSha256"])
        self.assertEqual(row["inForce"]["through"], "2023-07-14")


if __name__ == "__main__":
    unittest.main()
