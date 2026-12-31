import copy
import unittest

from import_fppr_2026_consolidation import SECTION_IDS, compare


class FPPRConfirmationTest(unittest.TestCase):
    def test_compares_clause_labels_and_words_allowing_pdf_typography(self):
        pdf = [{"number": n, "repealed": False, "blocks": [{"ref": "(1)(a)", "text": "Holder’s  duty."}]}
               for n in SECTION_IDS]
        xml = copy.deepcopy(pdf)
        xml[0]["blocks"][0]["text"] = "Holder's duty."
        pit = {"2026-01-01": ["14"]}
        self.assertEqual(set(compare(pdf, xml, pit)), set(SECTION_IDS))
        xml[0]["blocks"][0]["ref"] = "(1)(b)"
        with self.assertRaisesRegex(ValueError, "differs"):
            compare(pdf, xml, pit)

    def test_refuses_a_later_cited_or_unclassified_change(self):
        rows = [{"number": n, "repealed": False, "blocks": [{"text": "Unchanged."}]} for n in SECTION_IDS]
        for change in ("34.2", "*"):
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "recorded change"):
                compare(rows, rows, {"2026-01-01": ["14"], "2026-08-01": [change]})

    def test_refuses_missing_cited_text_or_unverified_commencement(self):
        with self.assertRaisesRegex(ValueError, "amendment"):
            compare([], [], {})
        with self.assertRaisesRegex(ValueError, "missing"):
            compare([], [], {"2026-01-01": ["14"]})
